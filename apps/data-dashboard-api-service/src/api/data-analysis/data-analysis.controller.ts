import { Body, Controller, Post, Req } from '@nestjs/common'
import {
  IAttributionAnalysisReq,
  IEventAnalysisReq,
  IEventAnalysisRes,
  IFunnelAnalysisReq,
  ILtvAnalysisReq,
  ILtvAnalysisRes,
  IQueryDownloadTaskReq,
  IQueryDownloadTaskRes,
  IRetentionAnalysisReq,
  IRetentionAnalysisRes,
  ISegmentCreateReq,
  ISegmentExportReq,
  ISegmentQueryReq,
  ISegmentQueryRes,
  ISegmentStats,
  ISqlQueryReq,
  ISqlQueryRes,
  ISubmitDownloadTaskReq,
  ISubmitDownloadTaskRes,
  IUser,
  IUserPathAnalysisReq,
  IUtmAnalysisReq,
  IUtmAnalysisRes,
} from "@probe-x/shared-types/src"
import { User } from "@probe-x/shared-utils/src/lib/backend-common"
import { EventAnalysisService } from "./event-analysis.service"
import { FunnelAnalysisService } from "./funnel-analysis.service"
import { UserPathAnalysisService } from "./user-path-analysis.service"
import { AttributionAnalysisService } from "./attribution-analysis.service"
import { RetentionAnalysisService } from "./retention-analysis.service"
import { LtvAnalysisService } from "./ltv-analysis.service"
import { UserSegmentationService } from "./user-segmentation.service"
import { SqlAnalysisService } from "./sql-analysis.service"
import { UtmAnalysisService } from "./utm-analysis.service"
import { DataAnalysisRecordService } from "./record.service"
import { Request } from 'express'
import { RequirePermissions } from '../../guard/permission.guard'

@Controller('/data-analysis')
export class DataAnalysisController {
  constructor(
    private readonly eventAnalysisService: EventAnalysisService,
    private readonly funnelAnalysisService: FunnelAnalysisService,
    private readonly userPathAnalysisService: UserPathAnalysisService,
    private readonly attributionAnalysisService: AttributionAnalysisService,
    private readonly retentionAnalysisService: RetentionAnalysisService,
    private readonly ltvAnalysisService: LtvAnalysisService,
    private readonly userSegmentationService: UserSegmentationService,
    private readonly sqlAnalysisService: SqlAnalysisService,
    private readonly utmAnalysisService: UtmAnalysisService,
    private readonly dataAnalysisRecordService: DataAnalysisRecordService,
  ) {
  }

  /**
   * 事件分析 - 查询数据任务
   */
  @Post('/event/query')
  @RequirePermissions('data:analysis:view')
  async queryEvent(
    @Body() data: IEventAnalysisReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<IEventAnalysisRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/event/query', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    // 记录查询日志
    const startTime = Date.now()
    try {
      const res = await this.eventAnalysisService.queryEvent(data, user)
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, Array.isArray(res) ? res.length : 0, true).catch(err => console.error('记录查询日志失败:', err))
      // TODO 这里可以调用Redis缓存一下，下次进来直接给就行
      return res
    } catch (error) {
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, 0, false, error.message).catch(err => console.error('记录查询日志失败:', err))
      throw error
    }
  }

  /**
   * 事件分析 - 创建数据下载
   */
  @Post('/event/download')
  @RequirePermissions('data:analysis:export')
  async createDownloadTask(
    @Body() data: ISubmitDownloadTaskReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<ISubmitDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/event/download', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    const res = await this.eventAnalysisService.createDownloadTask(data, user)
    // 记录导出日志
    await this.dataAnalysisRecordService.recordExport(user, 'excel', '事件分析数据导出', data)
    return res
  }

  /**
   * 事件分析 - 查询下载数据任务进度
   */
  @Post('/event/download/task')
  @RequirePermissions('data:analysis:export')
  async queryDownloadTask(
    @Body() data: IQueryDownloadTaskReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<IQueryDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/event/download/task', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    return await this.eventAnalysisService.queryDownloadTask(data.taskId)
  }

  /**
   * 漏斗分析 - 查询数据任务
   */
  @Post('/funnel/query')
  @RequirePermissions('data:analysis:view')
  async queryFunnel(
    @Body() data: IFunnelAnalysisReq,
    @User() user: IUser,
    @Req() req: Request,
  ) {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/funnel/query', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    // 记录查询日志
    const startTime = Date.now()
    try {
      const res = await this.funnelAnalysisService.queryEvent(data, user)
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, Array.isArray(res) ? res.length : 0, true).catch(err => console.error('记录查询日志失败:', err))
      // TODO 这里可以调用Redis缓存一下，下次进来直接给就行
      return res
    } catch (error) {
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, 0, false, error.message).catch(err => console.error('记录查询日志失败:', err))
      throw error
    }
  }

  /**
   * 漏斗分析 - 创建数据下载
   */
  @Post('/funnel/download')
  @RequirePermissions('data:analysis:export')
  async createFunnelDownloadTask(
    @Body() data: ISubmitDownloadTaskReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<ISubmitDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/funnel/download', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    const res = await this.funnelAnalysisService.createDownloadTask(data, user)
    // 记录导出日志
    await this.dataAnalysisRecordService.recordExport(user, 'excel', '漏斗分析数据导出', data)
    return res
  }

  /**
   * 漏斗分析 - 查询下载数据任务进度
   */
  @Post('/funnel/download/task')
  @RequirePermissions('data:analysis:export')
  async queryFunnelDownloadTask(
    @Body() data: IQueryDownloadTaskReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<IQueryDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/funnel/download/task', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    return await this.funnelAnalysisService.queryDownloadTask(data.taskId)
  }

  /**
   * 用户路径分析 - 查询数据任务
   */
  @Post('/user-path/query')
  @RequirePermissions('data:analysis:view')
  async queryUserPath(
    @Body() data: IUserPathAnalysisReq,
    @User() user: IUser,
    @Req() req: Request,
  ) {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/user-path/query', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    // 记录查询日志
    const startTime = Date.now()
    try {
      const res = await this.userPathAnalysisService.queryEvent(data, user)
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, JSON.stringify(res).length, true).catch(err => console.error('记录查询日志失败:', err))
      // TODO 这里可以调用Redis缓存一下，下次进来直接给就行
      return res
    } catch (error) {
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, 0, false, error.message).catch(err => console.error('记录查询日志失败:', err))
      throw error
    }
  }

  /**
   * 用户路径分析 - 创建数据下载
   */
  @Post('/user-path/download')
  @RequirePermissions('data:analysis:export')
  async createUserPathDownloadTask(
    @Body() data: ISubmitDownloadTaskReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<ISubmitDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/user-path/download', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    const res = await this.userPathAnalysisService.createDownloadTask(data, user)
    // 记录导出日志
    await this.dataAnalysisRecordService.recordExport(user, 'excel', '用户路径分析数据导出', data)
    return res
  }

  /**
   * 用户路径分析 - 查询下载数据任务进度
   */
  @Post('/user-path/download/task')
  @RequirePermissions('data:analysis:export')
  async queryUserPathDownloadTask(
    @Body() data: IQueryDownloadTaskReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<IQueryDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/user-path/download/task', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    return await this.userPathAnalysisService.queryDownloadTask(data.taskId)
  }

  /**
   * 归因分析 - 查询数据任务
   */
  @Post('/attribution/query')
  @RequirePermissions('data:analysis:view')
  async queryAttribution(
    @Body() data: IAttributionAnalysisReq,
    @User() user: IUser,
    @Req() req: Request,
  ) {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/attribution/query', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    // 记录查询日志
    const startTime = Date.now()
    try {
      const res = await this.attributionAnalysisService.queryEvent(data, user)
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, JSON.stringify(res).length, true).catch(err => console.error('记录查询日志失败:', err))
      // TODO 这里可以调用Redis缓存一下，下次进来直接给就行
      return res
    } catch (error) {
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, 0, false, error.message).catch(err => console.error('记录查询日志失败:', err))
      throw error
    }
  }

  /**
   * 归因分析 - 创建数据下载
   */
  @Post('/attribution/download')
  @RequirePermissions('data:analysis:export')
  async createAttributionDownloadTask(
    @Body() data: ISubmitDownloadTaskReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<ISubmitDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/attribution/download', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    const res = await this.attributionAnalysisService.createDownloadTask(data, user)
    // 记录导出日志
    await this.dataAnalysisRecordService.recordExport(user, 'excel', '归因分析数据导出', data)
    return res
  }

  /**
   * 归因分析 - 查询下载数据任务进度
   */
  @Post('/attribution/download/task')
  @RequirePermissions('data:analysis:export')
  async queryAttributionDownloadTask(
    @Body() data: IQueryDownloadTaskReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<IQueryDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/attribution/download/task', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    return await this.attributionAnalysisService.queryDownloadTask(data.taskId)
  }

  /**
   * 留存分析 - 查询数据
   */
  @Post('/retention/query')
  @RequirePermissions('data:analysis:view')
  async queryRetention(
    @Body() data: IRetentionAnalysisReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<IRetentionAnalysisRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/retention/query', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    // 记录查询日志
    const startTime = Date.now()
    try {
      const res = await this.retentionAnalysisService.queryRetention(data, user)
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, res.cohorts.length, true).catch(err => console.error('记录查询日志失败:', err))
      return res
    } catch (error) {
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, 0, false, error.message).catch(err => console.error('记录查询日志失败:', err))
      throw error
    }
  }

  /**
   * 留存分析 - 创建数据下载
   */
  @Post('/retention/download')
  @RequirePermissions('data:analysis:export')
  async createRetentionDownloadTask(
    @Body() data: IRetentionAnalysisReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<ISubmitDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/retention/download', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    const res = await this.retentionAnalysisService.createDownloadTask(data, user)
    // 记录导出日志
    await this.dataAnalysisRecordService.recordExport(user, 'excel', '留存分析数据导出', data)
    return res
  }

  /**
   * 留存分析 - 查询下载数据任务进度
   */
  @Post('/retention/download/task')
  @RequirePermissions('data:analysis:export')
  async queryRetentionDownloadTask(
    @Body() data: IQueryDownloadTaskReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<IQueryDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/retention/download/task', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    return await this.retentionAnalysisService.queryDownloadTask(data.taskId)
  }

  /**
   * LTV 分析 - 查询数据
   */
  @Post('/ltv/query')
  @RequirePermissions('data:analysis:view')
  async queryLtv(
    @Body() data: ILtvAnalysisReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<ILtvAnalysisRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/ltv/query', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    // 记录查询日志
    const startTime = Date.now()
    try {
      const res = await this.ltvAnalysisService.queryLtv(data, user)
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, res.cohorts.length, true).catch(err => console.error('记录查询日志失败:', err))
      return res
    } catch (error) {
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, 0, false, error.message).catch(err => console.error('记录查询日志失败:', err))
      throw error
    }
  }

  /**
   * LTV 分析 - 创建数据下载
   */
  @Post('/ltv/download')
  @RequirePermissions('data:analysis:export')
  async createLtvDownloadTask(
    @Body() data: ILtvAnalysisReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<ISubmitDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/ltv/download', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    const res = await this.ltvAnalysisService.createDownloadTask(data, user)
    // 记录导出日志
    await this.dataAnalysisRecordService.recordExport(user, 'excel', 'LTV 分析数据导出', data)
    return res
  }

  /**
   * LTV 分析 - 查询下载数据任务进度
   */
  @Post('/ltv/download/task')
  @RequirePermissions('data:analysis:export')
  async queryLtvDownloadTask(
    @Body() data: IQueryDownloadTaskReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<IQueryDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/ltv/download/task', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    return await this.ltvAnalysisService.queryDownloadTask(data.taskId)
  }

  /**
   * 用户分群 - 创建分群
   */
  @Post('/segment/create')
  @RequirePermissions('data:analysis:view')
  async createSegment(
    @Body() data: ISegmentCreateReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<ISegmentStats> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/segment/create', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    // 记录查询日志
    const startTime = Date.now()
    try {
      const res = await this.userSegmentationService.createSegment(data, user)
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, res.totalUsers, true).catch(err => console.error('记录查询日志失败:', err))
      return res
    } catch (error) {
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, 0, false, error.message).catch(err => console.error('记录查询日志失败:', err))
      throw error
    }
  }

  /**
   * 用户分群 - 查询分群用户列表
   */
  @Post('/segment/query')
  @RequirePermissions('data:analysis:view')
  async querySegment(
    @Body() data: ISegmentQueryReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<ISegmentQueryRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/segment/query', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    // 记录查询日志
    const startTime = Date.now()
    try {
      const res = await this.userSegmentationService.querySegment(data, user)
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, res.users.length, true).catch(err => console.error('记录查询日志失败:', err))
      return res
    } catch (error) {
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, 0, false, error.message).catch(err => console.error('记录查询日志失败:', err))
      throw error
    }
  }

  /**
   * 用户分群 - 导出分群用户列表
   */
  @Post('/segment/export')
  @RequirePermissions('data:analysis:export')
  async exportSegment(
    @Body() data: ISegmentExportReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<{ users: string[]; total: number }> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/segment/export', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    // 记录导出日志
    await this.dataAnalysisRecordService.recordExport(user, 'csv', '用户分群导出', data)

    return await this.userSegmentationService.exportSegment(data.segmentId, user)
  }

  /**
   * SQL 查询分析 - 执行查询
   */
  @Post('/sql/query')
  @RequirePermissions('data:analysis:view')
  async querySql(
    @Body() data: ISqlQueryReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<ISqlQueryRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/sql/query', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    // 记录查询日志
    const startTime = Date.now()
    try {
      const res = await this.sqlAnalysisService.executeQuery(data)
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, res.rowCount, true).catch(err => console.error('记录查询日志失败:', err))
      return res
    } catch (error) {
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, 0, false, error.message).catch(err => console.error('记录查询日志失败:', err))
      throw error
    }
  }

  /**
   * UTM 分析 - 查询数据
   */
  @Post('/utm/query')
  @RequirePermissions('data:analysis:view')
  async queryUtm(
    @Body() data: IUtmAnalysisReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<IUtmAnalysisRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/utm/query', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    // 记录查询日志
    const startTime = Date.now()
    try {
      const res = await this.utmAnalysisService.query(data, user)
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, res.rows.length, true).catch(err => console.error('记录查询日志失败:', err))
      return res
    } catch (error) {
      const duration = Date.now() - startTime
      this.dataAnalysisRecordService.recordQuery(user, JSON.stringify(data), duration, 0, false, error.message).catch(err => console.error('记录查询日志失败:', err))
      throw error
    }
  }

  /**
   * UTM 分析 - 创建数据下载
   */
  @Post('/utm/download')
  @RequirePermissions('data:analysis:export')
  async createUtmDownloadTask(
    @Body() data: IUtmAnalysisReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<ISubmitDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/utm/download', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    const res = await this.utmAnalysisService.createDownloadTask(data, user)
    // 记录导出日志
    await this.dataAnalysisRecordService.recordExport(user, 'excel', 'UTM 分析数据导出', data)
    return res
  }

  /**
   * UTM 分析 - 查询下载数据任务进度
   */
  @Post('/utm/download/task')
  @RequirePermissions('data:analysis:export')
  async queryUtmDownloadTask(
    @Body() data: IQueryDownloadTaskReq,
    @User() user: IUser,
    @Req() req: Request,
  ): Promise<IQueryDownloadTaskRes> {
    // 记录访问日志（fire-and-forget，失败仅打日志不影响主流程）
    this.dataAnalysisRecordService.recordAccess(user, 'api_call', '/data-analysis/utm/download/task', req.ip, req.get('User-Agent') || undefined).catch(err => console.error('记录访问日志失败:', err))

    return await this.utmAnalysisService.queryDownloadTask(data.taskId)
  }
}
