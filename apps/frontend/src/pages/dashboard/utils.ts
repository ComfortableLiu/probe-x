import dayjs from "dayjs"
import queryString from "query-string"
import type { EChartsOption } from "echarts"
import type { TableProps } from "antd"
import { AnalysisType } from "@probe-x/shared-types/src"
import type {
  GenericEventAnalysisResult,
  IAttributionAnalysisRes,
  IDashboard,
  IDashboardConfig,
  IDashboardDataRes,
  IFunnelAnalysisRes,
  ILtvAnalysisRes,
  IRetentionAnalysisRes,
  IUtmAnalysisRes,
  IUtmAnalysisRow,
  IUserPathAnalysisRes,
  UtmDimension,
} from "@probe-x/shared-types/src"
import {
  Metrics,
  RetentionGranularity,
  UTM_DIMENSION_LABEL,
  utmDimAlias,
  utmMetricDateAlias,
  utmMetricTotalAlias,
} from "@probe-x/shared-types/src"
import { METRIC_LABEL } from "@pages/data-analysis/utm/type"
import { escapeHtml } from "@/utils"

// 分析类型中文名映射
export const ANALYSIS_TYPE_TEXT: Record<AnalysisType, string> = {
  [AnalysisType.EVENT]: '事件分析',
  [AnalysisType.FUNNEL]: '漏斗分析',
  [AnalysisType.USER_PATH]: '用户路径分析',
  [AnalysisType.ATTRIBUTION]: '归因分析',
  [AnalysisType.UTM]: 'UTM 分析',
  [AnalysisType.RETENTION]: '留存分析',
  [AnalysisType.LTV]: 'LTV 分析',
}

export interface IDashboardTableData {
  columns: TableProps['columns']
  dataSource: Record<string, unknown>[]
}

// 生成日期列表（YYYY-MM-DD），与事件分析 SQL 的日期别名规则配套
function buildDateList(timeRange?: [string, string]): string[] {
  if (!timeRange?.[0] || !timeRange?.[1]) return []
  const dates: string[] = []
  for (let i = dayjs(timeRange[0]); i.isBefore(dayjs(timeRange[1])) || i.isSame(dayjs(timeRange[1])); i = i.add(1, 'day')) {
    dates.push(i.format('YYYY-MM-DD'))
  }
  return dates
}

// 事件别名规则与 EventAnalysisSqlBuilder 的 getEventAlias/getEventDateAlias 保持一致
function buildEventAliases(eventInfoList: { eventName?: string }[]) {
  return eventInfoList.map((info, index) => ({
    alias: `event_${index}_${info.eventName?.replace(/\W+/g, '_') || 'unknown'}`,
    name: info.eventName || 'unknown_event',
  }))
}

// 分母为 0 或结果非有限值时按 0 处理，避免出现 NaN%/Infinity%
function calcConversionRate(value?: number, base?: number): number | undefined {
  if (value === undefined || base === undefined) return undefined
  if (!base) return 0
  const rate = value / base
  return Number.isFinite(rate) ? rate : 0
}

/**
 * 事件分析：折线图
 * timeRange 为页面生效的时间范围（全局/卡片单独设置），缺省时回退到看板保存的配置
 */
function buildEventChartOption(
  dashboard: IDashboard,
  data: GenericEventAnalysisResult[],
  timeRange?: [string, string],
): EChartsOption | null {
  const config = dashboard.config?.eventAnalysis
  const eventInfoList = config?.eventInfoList || []
  const dateList = buildDateList(timeRange || config?.timeRange)
  if (!data?.length || !eventInfoList.length || !dateList.length) return null

  const eventAliases = buildEventAliases(eventInfoList)

  // 「总体」维度在参数中是空字符串，分组判定时需要过滤掉
  const validDimension = (config?.dimension || []).filter(item => typeof item === 'string' && item.trim())

  // USERS/SESSIONS 是去重口径，按维度分组后每行是组内去重人数，跨行求和会重复计数，
  // 需按「事件 × 维度组合」逐行生成 series（只取前 10 个维度组合）；COUNT 或无维度时保持跨行求和
  const series = eventAliases.flatMap(({ alias, name }, index) => {
    const metric = eventInfoList[index]?.metrics
    const metricKeyOf = (date: string) => `${alias}_${date.replace(/-/g, '_')}`

    if (validDimension.length && (metric === Metrics.USERS || metric === Metrics.SESSIONS)) {
      return data.slice(0, 10).map(row => ({
        name: `${name} | ${validDimension.map(dim => String(row[dim] ?? '')).join(' / ')}`,
        type: 'line' as const,
        smooth: true,
        data: dateList.map(date => Number(row[metricKeyOf(date)]) || 0),
      }))
    }

    return [{
      name,
      type: 'line' as const,
      smooth: true,
      data: dateList.map(date => data.reduce((sum, row) => sum + (Number(row[metricKeyOf(date)]) || 0), 0)),
    }]
  })

  return {
    xAxis: {
      type: 'category',
      data: dateList,
      axisLabel: {
        rotate: dateList.length > 10 ? 30 : 0,
      },
    },
    yAxis: {
      type: 'value',
    },
    series,
    legend: {
      data: series.map(item => item.name),
      top: 0,
    },
    tooltip: {
      trigger: 'axis',
    },
  }
}

/**
 * 漏斗分析：漏斗图
 */
function buildFunnelChartOption(dashboard: IDashboard, data: IFunnelAnalysisRes): EChartsOption | null {
  const funnelInfoList = dashboard.config?.funnelAnalysis?.funnelInfoList || []
  if (!data?.length || !funnelInfoList.length) return null

  // 步骤字段名与后端生成规则一致：优先 stepName，为空时回退 step_{n}_value
  const stepKey = (index: number) => funnelInfoList[index].stepName || `step_${index + 1}_value`
  const chartData = funnelInfoList.map((item, index) => ({
    name: stepKey(index),
    value: Number(data[0][stepKey(index)]) || 0,
  }))

  return {
    tooltip: {
      trigger: 'item',
    },
    series: [
      {
        name: '转化率',
        type: 'funnel',
        left: '10%',
        top: 20,
        bottom: 20,
        width: '80%',
        min: 0,
        minSize: '0%',
        maxSize: '100%',
        sort: 'descending',
        gap: 2,
        label: {
          show: true,
          position: 'inside',
        },
        data: chartData,
      },
    ],
  }
}

/**
 * 用户路径分析：桑基图
 */
function buildUserPathChartOption(data: IUserPathAnalysisRes): EChartsOption | null {
  if (!data?.eventList?.length || !data?.edgeList?.length) return null

  // 统计每个节点的总流量（流出次数总和）
  const nodeTotalMap = new Map<string, number>()
  data.edgeList.forEach((link) => {
    if (!link.source || link.value <= 0) return
    nodeTotalMap.set(link.source, (nodeTotalMap.get(link.source) || 0) + link.value)
  })

  const nodes = data.eventList.map(event => ({
    name: event,
    totalValue: nodeTotalMap.get(event) || 0,
  }))
  // 过滤流量过小的边，避免看板小卡片里线条过于密集
  const links = data.edgeList.filter(link => link.value >= 5)
  if (!links.length) return null

  return {
    tooltip: {
      trigger: 'item',
      triggerOn: 'mousemove',
      formatter: (params: any) => {
        const getOriginalName = (name: string) => escapeHtml(name.replace(/_\d+$/, ''))
        if (params.dataType === 'link') {
          return `源事件：${getOriginalName(params.sourceName)}<br/>目标事件：${getOriginalName(params.targetName)}<br/>流转次数：${params.value}`
        }
        return `事件：${getOriginalName(params.name)}<br/>总流出次数：${params.data.totalValue || 0}`
      },
    },
    animation: false,
    series: [
      {
        type: 'sankey',
        emphasis: {
          focus: 'adjacency',
        },
        nodeAlign: 'right',
        roam: true,
        nodeWidth: 80,
        nodeGap: 15,
        data: nodes,
        links,
        lineStyle: {
          color: 'source',
          curveness: 0.4,
          opacity: 0.7,
        },
        label: {
          position: 'inside',
          align: 'center',
          verticalAlign: 'middle',
          fontSize: 10,
          formatter: (params: any) => (params.name as string).replace(/_\d+$/, ''),
        },
      },
    ],
  }
}

/**
 * 归因分析：各触点事件贡献度柱状图
 */
function buildAttributionChartOption(data: IAttributionAnalysisRes): EChartsOption | null {
  if (!data?.tableData?.length) return null

  const rows = data.tableData

  return {
    xAxis: {
      type: 'category',
      data: rows.map(row => row.touchPointData.attributionEventName),
      axisLabel: {
        rotate: rows.length > 6 ? 30 : 0,
      },
    },
    yAxis: {
      type: 'value',
      axisLabel: {
        formatter: '{value}%',
      },
    },
    series: [
      {
        name: '贡献度',
        type: 'bar',
        barMaxWidth: 40,
        data: rows.map(row => row.conversionData.contribution.rate),
      },
    ],
    tooltip: {
      trigger: 'axis',
      valueFormatter: value => `${value}%`,
    },
  }
}

/**
 * UTM 分析：合计 + Top N 分组的按天趋势折线图
 * 合计线取 summary 的按天列，不能拿分组行相加（用户数是 uniq 口径）
 */
function buildUtmChartOption(
  dashboard: IDashboard,
  data: IUtmAnalysisRes,
  timeRange?: [string, string],
): EChartsOption | null {
  const config = dashboard.config?.utmAnalysis
  const dimensions = config?.dimensions || []
  const metric = config?.metrics?.[0]
  const dateList = buildDateList(timeRange || config?.timeRange)
  if (!metric || !dateList.length || !data) return null

  const rows = data.rows || []
  const summary = data.summary
  const hasSummary = !!summary && Object.keys(summary).length > 0
  if (!rows.length && !hasSummary) return null

  // 看板卡片内简化展示：取值直接用原文，别名在分析详情页看
  const rowName = (row: IUtmAnalysisRow) =>
    dimensions.map((dim: UtmDimension) => String(row[utmDimAlias(dim)] ?? '')).join(' / ') || '未命名'

  const series: EChartsOption['series'] = []
  const legendData: string[] = []

  if (hasSummary) {
    legendData.push('合计')
    series.push({
      name: '合计',
      type: 'line',
      smooth: true,
      data: dateList.map(date => Number(summary[utmMetricDateAlias(metric, date)]) || 0),
    })
  }

  rows.slice(0, 10).forEach((row) => {
    const name = rowName(row)
    legendData.push(name)
    series.push({
      name,
      type: 'line',
      smooth: true,
      data: dateList.map(date => Number(row[utmMetricDateAlias(metric, date)]) || 0),
    })
  })

  return {
    xAxis: {
      type: 'category',
      data: dateList,
      axisLabel: {
        rotate: dateList.length > 10 ? 30 : 0,
      },
    },
    yAxis: {
      type: 'value',
    },
    series,
    legend: {
      data: legendData,
      top: 0,
      type: 'scroll',
    },
    tooltip: {
      trigger: 'axis',
    },
  }
}

/**
 * 留存分析：加权留存率折线图
 * x 轴为按窗口升序的「第N日/周/月」标签（单位跟随时间粒度），series 取 summary.avgRetentionRates 的加权留存率（百分比数值）
 */
function buildRetentionChartOption(dashboard: IDashboard, data: IRetentionAnalysisRes): EChartsOption | null {
  const config = dashboard.config?.retentionAnalysis
  const windows = [...(config?.retentionWindows || [])].sort((a, b) => a - b)
  if (!windows.length || !data?.cohorts?.length) return null

  // 窗口单位文案跟随时间粒度
  const unitLabel = config?.granularity === RetentionGranularity.WEEK
    ? '周'
    : config?.granularity === RetentionGranularity.MONTH
      ? '月'
      : '日'

  // 加权留存率按窗口建索引，配置窗口在汇总数据中缺失时按 0 处理
  const rateByDay = new Map<number, number>()
  const avgRetentionRates = data.summary?.avgRetentionRates || []
  avgRetentionRates.forEach(item => rateByDay.set(item.day, item.retentionRate))
  const labels = windows.map(day => `第${day}${unitLabel}`)

  return {
    xAxis: {
      type: 'category',
      data: labels,
    },
    yAxis: {
      type: 'value',
      axisLabel: {
        formatter: '{value}%',
      },
    },
    series: [
      {
        name: '加权留存率',
        type: 'line',
        smooth: true,
        data: windows.map(day => rateByDay.get(day) ?? 0),
      },
    ],
    legend: {
      data: ['加权留存率'],
      top: 0,
    },
    tooltip: {
      trigger: 'axis',
      valueFormatter: value => `${value}%`,
    },
  }
}

/**
 * LTV 分析：总计 ARPU 折线图
 * x 轴为按窗口升序的「LTV当日/LTV{N}日」标签，series 取 summary 中总计 ARPU（金额数值）
 */
function buildLtvChartOption(dashboard: IDashboard, data: ILtvAnalysisRes): EChartsOption | null {
  const config = dashboard.config?.ltvAnalysis
  const windows = [...(config?.ltvWindows || [])].sort((a, b) => a - b)
  if (!windows.length || !data?.summary?.windows?.length) return null

  // 总计 ARPU 按窗口建索引，配置窗口在汇总数据中缺失时按 0 处理
  const arpuByDay = new Map<number, number>()
  data.summary.windows.forEach((item) => {
    const arpu = item.metrics.total?.arpu
    if (arpu !== undefined) arpuByDay.set(item.day, arpu)
  })
  const labels = windows.map(day => day === 0 ? 'LTV当日' : `LTV${day}日`)

  return {
    xAxis: {
      type: 'category',
      data: labels,
    },
    yAxis: {
      type: 'value',
    },
    series: [
      {
        name: '总计-ARPU',
        type: 'line',
        smooth: true,
        data: windows.map(day => arpuByDay.get(day) ?? 0),
      },
    ],
    legend: {
      data: ['总计-ARPU'],
      top: 0,
    },
    tooltip: {
      trigger: 'axis',
    },
  }
}

/**
 * 根据看板分析类型构建图表配置
 */
export function buildChartOption(
  dashboard: IDashboard,
  res?: IDashboardDataRes,
  timeRange?: [string, string],
): EChartsOption | null {
  if (!res?.data) return null
  switch (dashboard.analysisType) {
    case AnalysisType.EVENT:
      return buildEventChartOption(dashboard, res.data, timeRange)
    case AnalysisType.FUNNEL:
      return buildFunnelChartOption(dashboard, res.data)
    case AnalysisType.USER_PATH:
      return buildUserPathChartOption(res.data)
    case AnalysisType.ATTRIBUTION:
      return buildAttributionChartOption(res.data)
    case AnalysisType.UTM:
      return buildUtmChartOption(dashboard, res.data, timeRange)
    case AnalysisType.RETENTION:
      return buildRetentionChartOption(dashboard, res.data)
    case AnalysisType.LTV:
      return buildLtvChartOption(dashboard, res.data)
    default:
      return null
  }
}

/**
 * 事件分析表格：维度 + 事件 + 日期列（看板卡片内简化渲染，不做单元格合并）
 */
function buildEventTableData(
  dashboard: IDashboard,
  data: GenericEventAnalysisResult[],
  timeRange?: [string, string],
): IDashboardTableData | null {
  const config = dashboard.config?.eventAnalysis
  const eventInfoList = config?.eventInfoList || []
  const dateList = buildDateList(timeRange || config?.timeRange)
  if (!data?.length || !eventInfoList.length || !dateList.length) return null

  // 「总体」维度在参数中是空字符串，渲染列时需要过滤掉
  const validDimension = (config?.dimension || []).filter(item => typeof item === 'string' && item.trim())
  const eventAliases = buildEventAliases(eventInfoList)

  // 每个原始行（维度组合）拆成 N 个事件行
  const dataSource: Record<string, unknown>[] = []
  data.forEach((rawRow, rowIndex) => {
    eventAliases.forEach(({ alias, name }, eventIndex) => {
      const tableRow: Record<string, unknown> = {
        key: `${rowIndex}_${eventIndex}`,
        eventName: name,
      }
      validDimension.forEach((dimKey) => {
        tableRow[dimKey] = rawRow[dimKey]
      })
      dateList.forEach((date) => {
        const metricKey = `${alias}_${date.replace(/-/g, '_')}`
        tableRow[date] = rawRow[metricKey] || 0
      })
      dataSource.push(tableRow)
    })
  })

  const columns: TableProps['columns'] = [
    ...validDimension.map(dimKey => ({
      title: dimKey,
      dataIndex: dimKey,
      width: 120,
    })),
    {
      title: '事件名称',
      dataIndex: 'eventName',
      width: 150,
    },
    ...dateList.map(date => ({
      title: date,
      dataIndex: date,
      width: 110,
    })),
  ]

  return { columns, dataSource }
}

/**
 * 漏斗分析表格：步骤 / 数值 / 单步转化率
 */
function buildFunnelTableData(dashboard: IDashboard, data: IFunnelAnalysisRes): IDashboardTableData | null {
  const funnelInfoList = dashboard.config?.funnelAnalysis?.funnelInfoList || []
  if (!data?.length || !funnelInfoList.length) return null

  const stepKey = (index: number) => funnelInfoList[index].stepName || `step_${index + 1}_value`
  const dataSource = funnelInfoList.map((item, index) => {
    const isFirst = index === 0
    const value = Number(data[0][stepKey(index)]) || 0
    const prevValue = isFirst ? undefined : Number(data[0][stepKey(index - 1)]) || 0
    const conversionRate = isFirst ? undefined : calcConversionRate(value, prevValue)
    return {
      key: stepKey(index),
      stepName: stepKey(index),
      value,
      conversionRate: conversionRate === undefined ? '--' : `${(conversionRate * 100).toFixed(2)}%`,
    }
  })

  const columns: TableProps['columns'] = [
    {
      title: '步骤',
      dataIndex: 'stepName',
    },
    {
      title: '数值',
      dataIndex: 'value',
      width: 120,
    },
    {
      title: '单步转化率',
      dataIndex: 'conversionRate',
      width: 120,
    },
  ]

  return { columns, dataSource }
}

/**
 * 归因分析表格：tableData 的扁平列渲染
 */
function buildAttributionTableData(data: IAttributionAnalysisRes): IDashboardTableData | null {
  if (!data?.tableData?.length) return null

  const dataSource = data.tableData.map((row, index) => ({
    key: index,
    attributionEventName: row.touchPointData.attributionEventName,
    totalCount: row.touchPointData.total_count,
    userCount: row.touchPointData.user_count,
    conversionMetric: row.conversionData.conversionMetric,
    conversionRate: `${row.conversionData.conversionRate}%`,
    contributionRate: `${row.conversionData.contribution.rate}%`,
  }))

  const columns: TableProps['columns'] = [
    {
      title: '归因事件',
      dataIndex: 'attributionEventName',
    },
    {
      title: '总次数',
      dataIndex: 'totalCount',
      width: 100,
    },
    {
      title: '用户数',
      dataIndex: 'userCount',
      width: 100,
    },
    {
      title: '转化指标',
      dataIndex: 'conversionMetric',
      width: 100,
    },
    {
      title: '转化率',
      dataIndex: 'conversionRate',
      width: 100,
    },
    {
      title: '贡献度',
      dataIndex: 'contributionRate',
      width: 100,
    },
  ]

  return { columns, dataSource }
}

/**
 * 用户路径分析表格：路径行（源事件 / 目标事件 / 流转次数）
 */
function buildUserPathTableData(data: IUserPathAnalysisRes): IDashboardTableData | null {
  if (!data?.edgeList?.length) return null

  const dataSource = [...data.edgeList]
    .sort((a, b) => b.value - a.value)
    .map((link, index) => ({
      key: index,
      source: link.source.replace(/_\d+$/, ''),
      target: link.target.replace(/_\d+$/, ''),
      value: link.value,
    }))

  const columns: TableProps['columns'] = [
    {
      title: '源事件',
      dataIndex: 'source',
    },
    {
      title: '目标事件',
      dataIndex: 'target',
    },
    {
      title: '流转次数',
      dataIndex: 'value',
      width: 100,
    },
  ]

  return { columns, dataSource }
}

/**
 * UTM 分析表格：UTM 维度 + 各指标区间合计（含合计行）
 */
function buildUtmTableData(dashboard: IDashboard, data: IUtmAnalysisRes): IDashboardTableData | null {
  const config = dashboard.config?.utmAnalysis
  const dimensions = config?.dimensions || []
  const metrics = config?.metrics || []
  if (!data || (!data.rows?.length && !Object.keys(data.summary || {}).length)) return null

  const dataSource: Record<string, unknown>[] = []
  const toRow = (row: IUtmAnalysisRow, key: string) => {
    const tableRow: Record<string, unknown> = { key }
    dimensions.forEach((dim: UtmDimension) => {
      tableRow[utmDimAlias(dim)] = row[utmDimAlias(dim)] ?? '-'
    })
    metrics.forEach((metric) => {
      tableRow[utmMetricTotalAlias(metric)] = Number(row[utmMetricTotalAlias(metric)]) || 0
    })
    return tableRow
  }

  // 合计行不按维度拆分，标签落在第一个维度列上
  if (data.summary && Object.keys(data.summary).length) {
    const summaryRow = toRow(data.summary, 'summary')
    if (dimensions.length) {
      summaryRow[utmDimAlias(dimensions[0])] = '合计'
    }
    dataSource.push(summaryRow)
  }
  data.rows.forEach((row, index) => dataSource.push(toRow(row, `row_${index}`)))

  const columns: TableProps['columns'] = [
    ...dimensions.map((dim: UtmDimension) => ({
      title: UTM_DIMENSION_LABEL[dim] || dim,
      dataIndex: utmDimAlias(dim),
      width: 160,
    })),
    ...metrics.map((metric) => ({
      title: METRIC_LABEL[metric] || metric,
      dataIndex: utmMetricTotalAlias(metric),
      width: 100,
    })),
  ]

  return { columns, dataSource }
}

/**
 * 留存分析表格：维度 + 队列日期 + 队列用户数 + 各窗口留存率
 * 留存率在后端已是百分比数值，直接渲染为 xx.xx% 字符串，维度值在队列日期前列展示
 * 窗口单位跟随时间粒度（第 N 日/周/月）；未成熟窗口（队列日期 + N 个粒度单位 > 今天）显示 '-'
 */
function buildRetentionTableData(dashboard: IDashboard, data: IRetentionAnalysisRes): IDashboardTableData | null {
  const config = dashboard.config?.retentionAnalysis
  // 「总体」维度在参数中是空字符串，渲染列时需要过滤掉
  const dimensions = (config?.dimension || []).filter(item => typeof item === 'string' && item.trim())
  const windows = [...(config?.retentionWindows || [])].sort((a, b) => a - b)
  if (!windows.length || !data?.cohorts?.length) return null

  // 窗口单位文案与未成熟判断的时间单位跟随时间粒度
  const unitLabel = config?.granularity === RetentionGranularity.WEEK
    ? '周'
    : config?.granularity === RetentionGranularity.MONTH
      ? '月'
      : '日'
  const dayjsUnit = config?.granularity === RetentionGranularity.WEEK
    ? 'week' as const
    : config?.granularity === RetentionGranularity.MONTH
      ? 'month' as const
      : 'day' as const
  const isWindowImmature = (cohortDate: string, day: number) => dayjs(cohortDate).add(day, dayjsUnit).isAfter(dayjs(), 'day')

  const dataSource = data.cohorts.map((cohort, index) => {
    const rateByDay = new Map<number, number>()
    cohort.windows.forEach(item => rateByDay.set(item.day, item.retentionRate))
    const tableRow: Record<string, unknown> = { key: index }
    dimensions.forEach((dim) => {
      tableRow[dim] = cohort.dimensionValues?.[dim] ?? '-'
    })
    tableRow.cohortDate = cohort.cohortDate
    tableRow.cohortSize = cohort.cohortSize
    windows.forEach((day) => {
      const rate = rateByDay.get(day)
      tableRow[`retention_${day}d`] = rate === undefined || isWindowImmature(cohort.cohortDate, day) ? '-' : `${Number(rate).toFixed(2)}%`
    })
    return tableRow
  })

  const columns: TableProps['columns'] = [
    ...dimensions.map(dim => ({
      title: dim,
      dataIndex: dim,
      width: 120,
    })),
    {
      title: '队列日期',
      dataIndex: 'cohortDate',
      width: 120,
    },
    {
      title: '队列用户数',
      dataIndex: 'cohortSize',
      width: 110,
    },
    ...windows.map(day => ({
      title: `第${day}${unitLabel}留存率`,
      dataIndex: `retention_${day}d`,
      width: 120,
    })),
  ]

  return { columns, dataSource }
}

/**
 * LTV 分析表格：初始日期 + 初始人数 + 各窗口总计 ARPU
 * 未成熟窗口（初始日期 + N 天 > 今天）显示 '-'
 */
function buildLtvTableData(dashboard: IDashboard, data: ILtvAnalysisRes): IDashboardTableData | null {
  const config = dashboard.config?.ltvAnalysis
  const windows = [...(config?.ltvWindows || [])].sort((a, b) => a - b)
  if (!windows.length || !data?.cohorts?.length) return null

  const isWindowImmature = (cohortDate: string, day: number) => dayjs(cohortDate).add(day, 'day').isAfter(dayjs(), 'day')

  const dataSource = data.cohorts.map((cohort, index) => {
    const arpuByDay = new Map<number, number>()
    cohort.windows.forEach((item) => {
      const arpu = item.metrics.total?.arpu
      if (arpu !== undefined) arpuByDay.set(item.day, arpu)
    })
    const tableRow: Record<string, unknown> = {
      key: index,
      cohortDate: cohort.cohortDate,
      initialUsers: cohort.initialUsers,
    }
    windows.forEach((day) => {
      const arpu = arpuByDay.get(day)
      tableRow[`ltv_${day}d`] = arpu === undefined || isWindowImmature(cohort.cohortDate, day) ? '-' : Number(arpu).toFixed(2)
    })
    return tableRow
  })

  const columns: TableProps['columns'] = [
    {
      title: '初始日期',
      dataIndex: 'cohortDate',
      width: 120,
    },
    {
      title: '初始人数',
      dataIndex: 'initialUsers',
      width: 110,
    },
    ...windows.map(day => ({
      title: `LTV${day}日ARPU(总计)`,
      dataIndex: `ltv_${day}d`,
      width: 150,
    })),
  ]

  return { columns, dataSource }
}

/**
 * 根据看板分析类型构建表格行列数据
 */
export function buildTableData(
  dashboard: IDashboard,
  res?: IDashboardDataRes,
  timeRange?: [string, string],
): IDashboardTableData | null {
  if (!res?.data) return null
  switch (dashboard.analysisType) {
    case AnalysisType.EVENT:
      return buildEventTableData(dashboard, res.data, timeRange)
    case AnalysisType.FUNNEL:
      return buildFunnelTableData(dashboard, res.data)
    case AnalysisType.USER_PATH:
      return buildUserPathTableData(res.data)
    case AnalysisType.ATTRIBUTION:
      return buildAttributionTableData(res.data)
    case AnalysisType.UTM:
      return buildUtmTableData(dashboard, res.data)
    case AnalysisType.RETENTION:
      return buildRetentionTableData(dashboard, res.data)
    case AnalysisType.LTV:
      return buildLtvTableData(dashboard, res.data)
    default:
      return null
  }
}


// 分析类型对应的 config 字段名
const ANALYSIS_CONFIG_KEY: Record<AnalysisType, keyof IDashboardConfig> = {
  [AnalysisType.EVENT]: 'eventAnalysis',
  [AnalysisType.FUNNEL]: 'funnelAnalysis',
  [AnalysisType.USER_PATH]: 'userPathAnalysis',
  [AnalysisType.ATTRIBUTION]: 'attributionAnalysis',
  [AnalysisType.UTM]: 'utmAnalysis',
  [AnalysisType.RETENTION]: 'retentionAnalysis',
  [AnalysisType.LTV]: 'ltvAnalysis',
}

// 分析类型对应的详情页路由
const ANALYSIS_DETAIL_ROUTE: Record<AnalysisType, string> = {
  [AnalysisType.EVENT]: '/data-analysis/event',
  [AnalysisType.FUNNEL]: '/data-analysis/funnel',
  [AnalysisType.USER_PATH]: '/data-analysis/userPath',
  [AnalysisType.ATTRIBUTION]: '/data-analysis/attribution',
  [AnalysisType.UTM]: '/data-analysis/utm',
  [AnalysisType.RETENTION]: '/data-analysis/retention',
  [AnalysisType.LTV]: '/data-analysis/ltv',
}

/**
 * 构建看板对应的分析详情页 URL
 * 使用卡片当前生效的时间覆盖保存时的日期，其余分析参数及 dashboardId 保持一致。
 */
export function buildDetailUrl(dashboard: IDashboard, timeRange?: [string, string]): string | null {
  const route = ANALYSIS_DETAIL_ROUTE[dashboard.analysisType]
  const savedParams = dashboard.config?.[ANALYSIS_CONFIG_KEY[dashboard.analysisType]] as Record<string, unknown> | undefined
  if (!route || !savedParams || !Object.keys(savedParams).length) return null
  const queryParams = timeRange ? { ...savedParams, timeRange } : savedParams

  // 对象参数序列化为 JSON 字符串，与 useRouter 的 refresh 方法解析方式一致
  const obj: Record<string, unknown> = {}
  Object.keys(queryParams).forEach((key) => {
    const value = queryParams[key]
    obj[key] = typeof value === 'object' && value !== null ? JSON.stringify(value) : value
  })
  obj.dashboardId = dashboard.id

  return `${route}?${queryString.stringify(obj)}`
}
