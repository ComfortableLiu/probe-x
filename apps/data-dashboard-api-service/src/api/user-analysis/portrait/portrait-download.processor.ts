import { Inject } from '@nestjs/common'
import { Processor, WorkerHost } from '@nestjs/bullmq'
import type { Job } from 'bullmq'
import { PassThrough } from 'node:stream'
import dayjs from 'dayjs'
import {
  BusinessException,
  MinioService,
  RedisService,
} from '@probe-x/shared-utils/src/lib/backend-common'
import type { IUser } from '@probe-x/shared-types/src'
import { DataAnalysisRecordService } from '../../data-analysis/record.service'
import { PORTRAIT_CH_SETTINGS, UserPortraitService } from './user-portrait.service'
import { UserPortraitReportService } from './portrait-report.service'
import {
  buildPortraitWorkbook,
  PORTRAIT_DOWNLOAD_QUEUE,
  PORTRAIT_DOWNLOAD_TASK_KEY,
} from './portrait-export-workbook'
import type { IPortraitDownloadJobData } from './portrait-export-workbook'

@Processor(PORTRAIT_DOWNLOAD_QUEUE)
export class UserPortraitDownloadProcessor extends WorkerHost {
  constructor(
    private readonly redisService: RedisService,
    private readonly minioService: MinioService,
    private readonly portraitService: UserPortraitService,
    private readonly reportService: UserPortraitReportService,
    @Inject(DataAnalysisRecordService) private readonly recordService: DataAnalysisRecordService,
  ) {
    super()
  }

  async process(job: Job<IPortraitDownloadJobData>) {
    const { taskId, createTime } = job.data
    const key = PORTRAIT_DOWNLOAD_TASK_KEY + taskId

    try {
      if (!job.data.reportId && !job.data.request) {
        throw new BusinessException('导出任务缺少 reportId 或 request 参数')
      }
      const user = {
        userId: job.data.initiator?.userId || 0,
        username: job.data.initiator?.username || '',
      } as IUser
      const result = job.data.reportId
        ? await this.reportService.getResultSnapshot(job.data.reportId)
        : await this.portraitService.query(job.data.request!, user, { ...PORTRAIT_CH_SETTINGS, max_execution_time: 180 })

      const workbook = buildPortraitWorkbook(result)
      const excelStream = new PassThrough()
      const fileName = `portrait_${dayjs(createTime).format('YYYYMMDD_HHmmss')}_${taskId}.xlsx`
      const [fileKey] = await Promise.all([
        this.minioService.uploadStream(
          excelStream,
          fileName,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ),
        workbook.xlsx.write(excelStream).then(() => {
          excelStream.end()
        }, err => {
          excelStream.destroy(err)
          throw err
        }),
      ])

      const downloadUrl = await this.minioService.getPresignedDownloadUrl(fileKey)
      await this.redisService.set(key, {
        ...job.data,
        status: 'SUCCESS',
        downloadUrl,
        fileKey,
      }, 30 * 60)

      await Promise.resolve(
        this.recordService.updateTaskStatus(
          taskId,
          2,
          result.results?.length || 0,
          undefined,
          Math.floor((Date.now() - createTime) / 1000),
        ),
      ).catch(err => console.error('更新导出任务状态失败:', err))
    } catch (error) {
      await this.redisService.set(key, { ...job.data, status: 'FAIL' }, 30 * 60)
      await Promise.resolve(
        this.recordService.updateTaskStatus(
          taskId,
          3,
          undefined,
          (error as Error)?.message || String(error),
          Math.floor((Date.now() - createTime) / 1000),
        ),
      ).catch(() => undefined)
      throw error
    }
  }
}
