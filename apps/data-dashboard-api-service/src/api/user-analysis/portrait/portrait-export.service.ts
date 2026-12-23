import { Injectable } from '@nestjs/common'
import { InjectQueue } from '@nestjs/bullmq'
import type { Queue } from 'bullmq'
import { v4 as uuidv4 } from 'uuid'
import {
  BusinessException,
  RedisService,
} from '@probe-x/shared-utils/src/lib/backend-common'
import type {
  IPortraitDownloadReq,
  IQueryDownloadTaskRes,
  ISubmitDownloadTaskRes,
  IUser,
} from '@probe-x/shared-types/src'
import { DataAnalysisRecordService } from '../../data-analysis/record.service'
import { AuthorizationService } from '../../../service/authorization.service'
import { UserPortraitReportService } from './portrait-report.service'
import {
  PORTRAIT_DOWNLOAD_QUEUE,
  PORTRAIT_DOWNLOAD_TASK,
  PORTRAIT_DOWNLOAD_TASK_KEY,
} from './portrait-export-workbook'
import type { IPortraitDownloadJobData } from './portrait-export-workbook'

type StoredPortraitDownloadTask = IPortraitDownloadJobData & {
  status: string
  downloadUrl?: string
}

@Injectable()
export class UserPortraitExportService {
  constructor(
    private readonly redisService: RedisService,
    @InjectQueue(PORTRAIT_DOWNLOAD_QUEUE) private readonly exportQueue: Queue,
    private readonly recordService: DataAnalysisRecordService,
    private readonly reportService: UserPortraitReportService,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async createDownload(data: IPortraitDownloadReq, user: IUser): Promise<ISubmitDownloadTaskRes> {
    const rawReport = data?.reportId
    const rawReq = data?.request
    const hasReportField = rawReport !== undefined && rawReport !== null
    const hasReqField = rawReq !== undefined && rawReq !== null
    if (hasReportField === hasReqField) {
      throw new BusinessException('reportId 与 request 必须且只能传一个')
    }

    if (hasReportField && (typeof rawReport !== 'string' || !rawReport.trim())) {
      throw new BusinessException('reportId 与 request 必须且只能传一个')
    }
    if (hasReqField && (!rawReq || typeof rawReq !== 'object' || Array.isArray(rawReq))) {
      throw new BusinessException('reportId 与 request 必须且只能传一个')
    }

    const hasReport = hasReportField
    if (hasReport) {
      await this.reportService.detail({ reportId: (rawReport as string).trim() }, user)
    }

    const taskId = uuidv4()
    const jobData: IPortraitDownloadJobData = {
      taskId,
      createTime: Date.now(),
      initiator: { userId: user?.userId || 0, username: user?.username || '' },
      ...(hasReport ? { reportId: (rawReport as string).trim() } : { request: rawReq }),
    }

    await this.redisService.set(
      PORTRAIT_DOWNLOAD_TASK_KEY + taskId,
      { ...jobData, status: 'RUNNING' },
      24 * 60 * 60,
    )
    await Promise.resolve(
      this.recordService.recordTask(
        taskId,
        '用户群画像分析导出',
        user,
        JSON.stringify({ reportId: hasReport ? (rawReport as string).trim() : null }),
        1,
      ),
    ).catch(err => console.error('记录导出任务失败:', err))

    try {
      await this.exportQueue.add(PORTRAIT_DOWNLOAD_TASK, jobData, { jobId: taskId })
    } catch (err) {
      const msg = (err as Error)?.message || String(err)
      await Promise.resolve(
        this.redisService.set(PORTRAIT_DOWNLOAD_TASK_KEY + taskId, { ...jobData, status: 'FAIL' }, 30 * 60),
      ).catch(() => undefined)
      await Promise.resolve(
        this.recordService.updateTaskStatus(
          taskId,
          3,
          undefined,
          msg,
          Math.floor((Date.now() - jobData.createTime) / 1000),
        ),
      ).catch(() => undefined)
      throw new BusinessException('提交导出任务失败，请稍后重试')
    }
    return { taskId }
  }

  async queryDownloadTask(taskId: string, user: IUser): Promise<IQueryDownloadTaskRes> {
    if (typeof taskId !== 'string' || !taskId.trim() || taskId.trim().length > 64) {
      throw new BusinessException('taskId 不合法')
    }
    const res = await this.redisService.get<StoredPortraitDownloadTask>(PORTRAIT_DOWNLOAD_TASK_KEY + taskId)
    if (!res) throw new BusinessException('任务不存在或已过期')

    const isOwner = res.initiator?.userId === user?.userId && user?.userId !== undefined
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!isOwner && !isAdmin) {
      throw new BusinessException('无权查看该导出任务')
    }

    return {
      status: res.status as 'RUNNING' | 'SUCCESS' | 'FAIL',
      ...(res.status === 'SUCCESS' && res.downloadUrl ? { downloadUrl: res.downloadUrl } : {}),
    }
  }
}
