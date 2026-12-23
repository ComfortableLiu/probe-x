import { Body, Controller, Get, Post, Req } from '@nestjs/common'
import type { Request } from 'express'
import { User } from '@probe-x/shared-utils/src/lib/backend-common'
import type {
  IAudienceEstimateReq,
  IAudienceEstimateRes,
  IAudienceUsersReq,
  IAudienceUsersRes,
  IPortraitDownloadReq,
  IPortraitQueryReq,
  IPortraitQueryRes,
  IPortraitReportDeleteReq,
  IPortraitReportDetail,
  IPortraitReportDetailReq,
  IPortraitReportListReq,
  IPortraitReportListRes,
  IPortraitReportRecalculateReq,
  IPortraitReportSaveReq,
  IPortraitReportUpdateReq,
  IPortraitSegmentCreateReq,
  IPortraitSegmentDeleteReq,
  IPortraitSegmentDetailReq,
  IPortraitSegmentItem,
  IPortraitSegmentListReq,
  IPortraitSegmentListRes,
  IPortraitSegmentRefreshReq,
  IPortraitSegmentUpdateReq,
  IPortraitTemplateCreateReq,
  IPortraitTemplateDeleteReq,
  IPortraitTemplateDetail,
  IPortraitTemplateDetailReq,
  IPortraitTemplateListReq,
  IPortraitTemplateListRes,
  IPortraitTemplateUpdateReq,
  IQueryDownloadTaskRes,
  ISubmitDownloadTaskRes,
  IUser,
  IUserPortraitAppItem,
} from '@probe-x/shared-types/src'
import { RequirePermissions } from '../../../guard/permission.guard'
import { DataAnalysisRecordService } from '../../data-analysis/record.service'
import { UserPortraitAudienceService } from './audience.service'
import { UserPortraitSegmentService } from './segment.service'
import { UserPortraitService } from './user-portrait.service'
import { UserPortraitTemplateService } from './portrait-template.service'
import { UserPortraitReportService } from './portrait-report.service'
import { UserPortraitExportService } from './portrait-export.service'

@Controller('/user-analysis/portrait')
export class UserPortraitController {
  constructor(
    private readonly audienceService: UserPortraitAudienceService,
    private readonly segmentService: UserPortraitSegmentService,
    private readonly portraitService: UserPortraitService,
    private readonly templateService: UserPortraitTemplateService,
    private readonly reportService: UserPortraitReportService,
    private readonly exportService: UserPortraitExportService,
    private readonly recordService: DataAnalysisRecordService,
  ) {}

  @Get('/apps')
  @RequirePermissions('data:analysis:view')
  listApps(@User() user: IUser, @Req() req: Request): Promise<IUserPortraitAppItem[]> {
    this.logAccess(user, '/apps', req)
    return this.audienceService.listApps()
  }

  @Post('/audience/estimate')
  @RequirePermissions('data:analysis:view')
  estimateAudience(@Body() body: IAudienceEstimateReq, @User() user: IUser, @Req() req: Request): Promise<IAudienceEstimateRes> {
    this.logAccess(user, '/audience/estimate', req)
    return this.audienceService.estimate(body, user)
  }

  @Post('/audience/users')
  @RequirePermissions('data:analysis:view')
  queryAudienceUsers(@Body() body: IAudienceUsersReq, @User() user: IUser, @Req() req: Request): Promise<IAudienceUsersRes> {
    this.logAccess(user, '/audience/users', req)
    return this.audienceService.queryUsers(body, user)
  }

  @Post('/segment/list')
  @RequirePermissions('data:analysis:view')
  listSegments(@Body() body: IPortraitSegmentListReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitSegmentListRes> {
    this.logAccess(user, '/segment/list', req)
    return this.segmentService.list(body, user)
  }

  @Post('/segment/detail')
  @RequirePermissions('data:analysis:view')
  getSegmentDetail(@Body() body: IPortraitSegmentDetailReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitSegmentItem> {
    this.logAccess(user, '/segment/detail', req)
    return this.segmentService.detail(body, user)
  }

  @Post('/segment/create')
  @RequirePermissions('data:analysis:view')
  createSegment(@Body() body: IPortraitSegmentCreateReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitSegmentItem> {
    this.logAccess(user, '/segment/create', req)
    return this.segmentService.create(body, user)
  }

  @Post('/segment/update')
  @RequirePermissions('data:analysis:view')
  updateSegment(@Body() body: IPortraitSegmentUpdateReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitSegmentItem> {
    this.logAccess(user, '/segment/update', req)
    return this.segmentService.update(body, user)
  }

  @Post('/segment/refresh')
  @RequirePermissions('data:analysis:view')
  refreshSegment(@Body() body: IPortraitSegmentRefreshReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitSegmentItem> {
    this.logAccess(user, '/segment/refresh', req)
    return this.segmentService.refresh(body, user)
  }

  @Post('/segment/delete')
  @RequirePermissions('data:analysis:view')
  deleteSegment(@Body() body: IPortraitSegmentDeleteReq, @User() user: IUser, @Req() req: Request): Promise<{ success: true }> {
    this.logAccess(user, '/segment/delete', req)
    return this.segmentService.delete(body, user)
  }

  @Post('/query')
  @RequirePermissions('data:analysis:view')
  queryPortrait(@Body() body: IPortraitQueryReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitQueryRes> {
    this.logAccess(user, '/query', req)
    return this.portraitService.query(body, user)
  }

  @Post('/template/list')
  @RequirePermissions('data:analysis:view')
  listTemplates(@Body() body: IPortraitTemplateListReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitTemplateListRes> {
    this.logAccess(user, '/template/list', req)
    return this.templateService.list(body, user)
  }

  @Post('/template/detail')
  @RequirePermissions('data:analysis:view')
  getTemplateDetail(@Body() body: IPortraitTemplateDetailReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitTemplateDetail> {
    this.logAccess(user, '/template/detail', req)
    return this.templateService.detail(body, user)
  }

  @Post('/template/create')
  @RequirePermissions('data:analysis:view')
  createTemplate(@Body() body: IPortraitTemplateCreateReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitTemplateDetail> {
    this.logAccess(user, '/template/create', req)
    return this.templateService.create(body, user)
  }

  @Post('/template/update')
  @RequirePermissions('data:analysis:view')
  updateTemplate(@Body() body: IPortraitTemplateUpdateReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitTemplateDetail> {
    this.logAccess(user, '/template/update', req)
    return this.templateService.update(body, user)
  }

  @Post('/template/delete')
  @RequirePermissions('data:analysis:view')
  deleteTemplate(@Body() body: IPortraitTemplateDeleteReq, @User() user: IUser, @Req() req: Request): Promise<{ success: true }> {
    this.logAccess(user, '/template/delete', req)
    return this.templateService.delete(body, user)
  }

  @Post('/report/save')
  @RequirePermissions('data:analysis:view')
  saveReport(@Body() body: IPortraitReportSaveReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitReportDetail> {
    this.logAccess(user, '/report/save', req)
    return this.reportService.save(body, user)
  }

  @Post('/report/list')
  @RequirePermissions('data:analysis:view')
  listReports(@Body() body: IPortraitReportListReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitReportListRes> {
    this.logAccess(user, '/report/list', req)
    return this.reportService.list(body, user)
  }

  @Post('/report/detail')
  @RequirePermissions('data:analysis:view')
  getReportDetail(@Body() body: IPortraitReportDetailReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitReportDetail> {
    this.logAccess(user, '/report/detail', req)
    return this.reportService.detail(body, user)
  }

  @Post('/report/update')
  @RequirePermissions('data:analysis:view')
  updateReport(@Body() body: IPortraitReportUpdateReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitReportDetail> {
    this.logAccess(user, '/report/update', req)
    return this.reportService.update(body, user)
  }

  @Post('/report/recalculate')
  @RequirePermissions('data:analysis:view')
  recalculateReport(@Body() body: IPortraitReportRecalculateReq, @User() user: IUser, @Req() req: Request): Promise<IPortraitQueryRes> {
    this.logAccess(user, '/report/recalculate', req)
    return this.reportService.recalculate(body, user)
  }

  @Post('/report/delete')
  @RequirePermissions('data:analysis:view')
  deleteReport(@Body() body: IPortraitReportDeleteReq, @User() user: IUser, @Req() req: Request): Promise<{ success: true }> {
    this.logAccess(user, '/report/delete', req)
    return this.reportService.delete(body, user)
  }

  @Post('/download')
  @RequirePermissions('data:analysis:export')
  createDownload(@Body() body: IPortraitDownloadReq, @User() user: IUser, @Req() req: Request): Promise<ISubmitDownloadTaskRes> {
    this.logAccess(user, '/download', req)
    return this.exportService.createDownload(body, user)
  }

  @Post('/download/task')
  @RequirePermissions('data:analysis:export')
  queryDownloadTask(@Body() body: { taskId?: string }, @User() user: IUser, @Req() req: Request): Promise<IQueryDownloadTaskRes> {
    this.logAccess(user, '/download/task', req)
    return this.exportService.queryDownloadTask(body?.taskId as string, user)
  }

  private logAccess(user: IUser, path: string, req: Request): void {
    try {
      Promise.resolve(
        this.recordService.recordAccess(
          user,
          'api_call',
          `/user-analysis/portrait${path}`,
          req?.ip,
          (req?.headers?.['user-agent'] as string) || undefined,
        ),
      ).catch(err => console.error('记录访问日志失败:', err))
    } catch (err) {
      console.error('记录访问日志失败:', err)
    }
  }
}
