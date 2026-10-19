import { Inject, Injectable } from '@nestjs/common'
import {
  ILtvAnalysisReq,
  ILtvAnalysisRes,
  ILtvCohortData,
  ILtvWindowMetrics,
  IQueryDownloadTaskRes,
  IUser,
} from "@probe-x/shared-types/src"
import { BusinessException, ClickHouseService, RedisService } from "@probe-x/shared-utils/src/lib/backend-common"
import { v4 as uuidv4 } from "uuid"
import { DOWNLOAD_TASK_KEY, IDownloadTask, QUEUE_NAME, QUEUE_TASK_NAME } from "@src/api/data-analysis/type"
import { InjectQueue } from "@nestjs/bullmq"
import { Queue } from "bullmq"
import { generateLtvAnalysisSql, LTV_TOTAL_METRIC_KEY } from "@src/api/data-analysis/LtvAnalysisSqlBuilder"
import { DataAnalysisRecordService } from "./record.service"
import dayjs from "dayjs"

type LtvMetricTotals = Omit<ILtvWindowMetrics, 'arpu' | 'arppu'>

function normalizeLtvWindows(ltvWindows: number[]): number[] {
  return [...new Set((ltvWindows || []).filter(day => Number.isInteger(day) && day >= 0 && day <= 365))]
    .sort((a, b) => a - b)
}

function roundAmount(value: number): number {
  return Number((Number(value) || 0).toFixed(2))
}

function roundUserCount(value: number): number {
  return Math.round(Number(value) || 0)
}

function createLtvWindowMetrics(
  initialUsers: number,
  values: Partial<LtvMetricTotals> = {},
): ILtvWindowMetrics {
  const totalRevenue = Number(values.totalRevenue) || 0
  const dailyRevenue = Number(values.dailyRevenue) || 0
  const cumulativeRevenueUsers = roundUserCount(values.cumulativeRevenueUsers || 0)
  const dailyRevenueUsers = roundUserCount(values.dailyRevenueUsers || 0)
  const newRevenueUsers = roundUserCount(values.newRevenueUsers || 0)

  return {
    arpu: roundAmount(initialUsers > 0 ? totalRevenue / initialUsers : 0),
    totalRevenue: roundAmount(totalRevenue),
    dailyRevenue: roundAmount(dailyRevenue),
    dailyRevenueUsers,
    cumulativeRevenueUsers,
    arppu: roundAmount(cumulativeRevenueUsers > 0 ? totalRevenue / cumulativeRevenueUsers : 0),
    newRevenueUsers,
  }
}

function createLtvSummary(
  cohorts: ILtvCohortData[],
  windows: number[],
  metricKeys: string[],
): ILtvAnalysisRes['summary'] {
  const initialUsers = cohorts.reduce((sum, cohort) => sum + cohort.initialUsers, 0)
  const today = dayjs().startOf('day')
  const summaryWindows = windows.map(day => {
    // 未成熟队列尚无完整窗口数据，汇总时统一剔除
    const matureCohorts = cohorts.filter(cohort => !dayjs(cohort.cohortDate).add(day, 'day').isAfter(today))
    const matureInitialUsers = matureCohorts.reduce((sum, cohort) => sum + cohort.initialUsers, 0)
    const metrics = metricKeys.reduce<Record<string, ILtvWindowMetrics>>((result, key) => {
      const totals = matureCohorts.reduce<LtvMetricTotals>((sum, cohort) => {
        const windowMetrics = cohort.windows.find(window => window.day === day)?.metrics[key]
        if (windowMetrics) {
          sum.totalRevenue += windowMetrics.totalRevenue
          sum.dailyRevenue += windowMetrics.dailyRevenue
          sum.dailyRevenueUsers += windowMetrics.dailyRevenueUsers
          sum.cumulativeRevenueUsers += windowMetrics.cumulativeRevenueUsers
          sum.newRevenueUsers += windowMetrics.newRevenueUsers
        }
        return sum
      }, {
        totalRevenue: 0,
        dailyRevenue: 0,
        dailyRevenueUsers: 0,
        cumulativeRevenueUsers: 0,
        newRevenueUsers: 0,
      })
      result[key] = createLtvWindowMetrics(matureInitialUsers, totals)
      return result
    }, {})

    return {
      day,
      metrics,
    }
  })

  return {
    initialUsers,
    windows: summaryWindows,
  }
}

@Injectable()
export class LtvAnalysisService {
  constructor(
    private readonly clickhouseService: ClickHouseService,
    private readonly redisService: RedisService,
    @InjectQueue(QUEUE_NAME)
    private readonly exportQueue: Queue,
    @Inject(DataAnalysisRecordService) private readonly dataAnalysisRecordService: DataAnalysisRecordService,
  ) {
  }

  /**
   * 查询 LTV 分析数据
   */
  async queryLtv(data: ILtvAnalysisReq, user: IUser): Promise<ILtvAnalysisRes> {
    // LTV 窗口归一化（与 SQL builder 一致：去重、升序、仅保留 0-365 的整数），保证列名与结果映射对得上
    const windows = normalizeLtvWindows(data.ltvWindows)
    // 维度列名（与 SQL builder 一致：去重并过滤空值，结果列名即原始维度名）
    const dimensionFields = [...new Set((data.dimension || []).filter(field => field && field.trim() !== ''))]

    // 拼接SQL语句
    const { sql, params, error } = generateLtvAnalysisSql(data)

    if (error) {
      throw new BusinessException(error)
    }

    if (!sql || sql.trim() === '') {
      throw new BusinessException('生成的SQL语句为空')
    }

    const events: ILtvAnalysisRes['events'] = data.revenueEvents.map((event, index) => ({
      key: `event_${index}`,
      eventName: event.eventName,
      valueProperty: event.valueProperty,
    }))
    const metricKeys = [...events.map(event => event.key), LTV_TOTAL_METRIC_KEY]
    let result: any[]
    try {
      result = await this.clickhouseService.query<any>(sql, params)
    } catch (error) {
      // ClickHouse 47（UNKNOWN_IDENTIFIER）：元数据已注册但表列缺失（属性注册时建列失败或表被重建）
      if ((error as { code?: string })?.code === '47') {
        throw new BusinessException('分析所需的属性列在 ClickHouse 中不存在，请先执行 node scripts/migrations/sync-meta-property-columns.cjs 同步表结构')
      }
      throw error
    }

    if (!result || !Array.isArray(result) || result.length === 0) {
      return {
        events,
        cohorts: [],
        summary: createLtvSummary([], windows, metricKeys),
      }
    }

    // 转换结果格式
    const cohorts: ILtvCohortData[] = result.map((row: any) => {
      const initialUsers = Number(row.initial_users) || 0
      const windowData = windows.map(day => {
        const metrics = metricKeys.reduce<Record<string, ILtvWindowMetrics>>((metricResult, key) => {
          metricResult[key] = createLtvWindowMetrics(initialUsers, {
            totalRevenue: Number(row[`${key}_cum_revenue_${day}d`]) || 0,
            dailyRevenue: Number(row[`${key}_daily_revenue_${day}d`]) || 0,
            cumulativeRevenueUsers: Number(row[`${key}_cum_users_${day}d`]) || 0,
            dailyRevenueUsers: Number(row[`${key}_daily_users_${day}d`]) || 0,
            newRevenueUsers: Number(row[`${key}_new_users_${day}d`]) || 0,
          })
          return metricResult
        }, {})

        return {
          day,
          metrics,
        }
      })

      // 维度值（ClickHouse 返回的列名即原始维度名）
      const dimensionValues: Record<string, string> = {}
      dimensionFields.forEach(field => {
        const value = row[field]
        dimensionValues[field] = value === null || value === undefined ? '' : String(value)
      })

      return {
        cohortDate: row.cohort_date,
        initialUsers,
        windows: windowData,
        ...(dimensionFields.length > 0 ? { dimensionValues } : {}),
      }
    })

    return {
      events,
      cohorts,
      summary: createLtvSummary(cohorts, windows, metricKeys),
    }
  }

  /**
   * 创建 LTV 分析数据下载任务
   */
  async createDownloadTask(data: ILtvAnalysisReq, user: IUser) {
    const taskId = uuidv4()
    // 拼接SQL语句
    const { sql, params, error } = generateLtvAnalysisSql(data)

    if (error) {
      throw new BusinessException(error)
    }

    const windows = normalizeLtvWindows(data.ltvWindows)
    const events = data.revenueEvents.map((event, index) => ({
      key: `event_${index}`,
      label: event.eventName,
    }))
    const taskData: IDownloadTask = {
      taskId,
      sql,
      sqlParams: params,
      downloadUrl: '',
      status: 'RUNNING',
      createTime: Date.now(),
      analysisType: 'ltv',
      ltvWindows: windows,
      ltvEventKeys: [...events, { key: LTV_TOTAL_METRIC_KEY, label: '总计' }],
    }

    // 记录任务
    await this.dataAnalysisRecordService.recordTask(taskId, 'LTV 分析数据导出', user, JSON.stringify(data))

    // 任务加入 BullMQ 队列（异步执行）
    await this.exportQueue.add(QUEUE_TASK_NAME, taskData, { jobId: taskId })
    // 任务状态写入 Redis，设置 24h TTL 防止无限堆积
    await this.redisService.set(DOWNLOAD_TASK_KEY + taskId, taskData, 60 * 60 * 24)
    return {
      taskId,
    }
  }

  /**
   * 查询下载任务进度
   */
  async queryDownloadTask(taskId: string): Promise<IQueryDownloadTaskRes> {
    const res = await this.redisService.get<IDownloadTask>(DOWNLOAD_TASK_KEY + taskId)
    if (!res) {
      throw new BusinessException('任务不存在')
    }
    return {
      status: res.status,
      downloadUrl: res.downloadUrl,
    }
  }
}
