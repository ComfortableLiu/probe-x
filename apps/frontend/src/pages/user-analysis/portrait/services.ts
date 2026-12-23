import request from '@/lib/request'
import type { IResult } from '@/lib/request/type'
import type {
  IUserPortraitAppItem,
  IUserPropertyListItem,
  IAudienceEstimateReq,
  IAudienceEstimateRes,
  IAudienceUsersReq,
  IAudienceUsersRes,
  IPortraitQueryReq,
  IPortraitQueryRes,
  IPortraitSegmentListReq,
  IPortraitSegmentListRes,
  IPortraitSegmentDetailReq,
  IPortraitSegmentItem,
  IPortraitSegmentCreateReq,
  IPortraitSegmentUpdateReq,
  IPortraitSegmentRefreshReq,
  IPortraitSegmentDeleteReq,
  IPortraitTemplateListReq,
  IPortraitTemplateListRes,
  IPortraitTemplateDetailReq,
  IPortraitTemplateDetail,
  IPortraitTemplateCreateReq,
  IPortraitTemplateUpdateReq,
  IPortraitTemplateDeleteReq,
  IPortraitReportSaveReq,
  IPortraitReportDetail,
  IPortraitReportListReq,
  IPortraitReportListRes,
  IPortraitReportDetailReq,
  IPortraitReportUpdateReq,
  IPortraitReportRecalculateReq,
  IPortraitReportDeleteReq,
  IPortraitDownloadReq,
  ISubmitDownloadTaskRes,
  IQueryDownloadTaskReq,
  IQueryDownloadTaskRes,
} from '@probe-x/shared-types/src'

const LONG_QUERY_TIMEOUT = 120000

export function getPortraitAppList(): Promise<IResult<IUserPortraitAppItem[]>> {
  return request<IUserPortraitAppItem[]>({
    url: '/user-analysis/portrait/apps',
    method: 'get',
  })
}

export function getPortraitUserPropertyList(appId?: string): Promise<IResult<IUserPropertyListItem[]>> {
  return request<IUserPropertyListItem[]>({
    url: '/user-analysis/property/list/simple',
    method: 'get',
    params: appId ? { appId } : {},
  })
}

export function estimatePortraitAudience(data: IAudienceEstimateReq): Promise<IResult<IAudienceEstimateRes>> {
  return request<IAudienceEstimateRes>({
    url: '/user-analysis/portrait/audience/estimate',
    method: 'post',
    data,
    timeout: LONG_QUERY_TIMEOUT,
  })
}

export function queryPortraitUsers(data: IAudienceUsersReq): Promise<IResult<IAudienceUsersRes>> {
  return request<IAudienceUsersRes>({
    url: '/user-analysis/portrait/audience/users',
    method: 'post',
    data,
    timeout: LONG_QUERY_TIMEOUT,
  })
}

export function queryPortraitAnalysis(data: IPortraitQueryReq): Promise<IResult<IPortraitQueryRes>> {
  return request<IPortraitQueryRes>({
    url: '/user-analysis/portrait/query',
    method: 'post',
    data,
    timeout: LONG_QUERY_TIMEOUT,
  })
}

export function listPortraitSegments(data: IPortraitSegmentListReq): Promise<IResult<IPortraitSegmentListRes>> {
  return request<IPortraitSegmentListRes>({
    url: '/user-analysis/portrait/segment/list',
    method: 'post',
    data,
  })
}

export function getPortraitSegmentDetail(data: IPortraitSegmentDetailReq): Promise<IResult<IPortraitSegmentItem>> {
  return request<IPortraitSegmentItem>({
    url: '/user-analysis/portrait/segment/detail',
    method: 'post',
    data,
  })
}

export function createPortraitSegment(data: IPortraitSegmentCreateReq): Promise<IResult<IPortraitSegmentItem>> {
  return request<IPortraitSegmentItem>({
    url: '/user-analysis/portrait/segment/create',
    method: 'post',
    data,
    timeout: LONG_QUERY_TIMEOUT,
  })
}

export function updatePortraitSegment(data: IPortraitSegmentUpdateReq): Promise<IResult<IPortraitSegmentItem>> {
  return request<IPortraitSegmentItem>({
    url: '/user-analysis/portrait/segment/update',
    method: 'post',
    data,
    timeout: LONG_QUERY_TIMEOUT,
  })
}

export function refreshPortraitSegment(data: IPortraitSegmentRefreshReq): Promise<IResult<IPortraitSegmentItem>> {
  return request<IPortraitSegmentItem>({
    url: '/user-analysis/portrait/segment/refresh',
    method: 'post',
    data,
    timeout: LONG_QUERY_TIMEOUT,
  })
}

export function deletePortraitSegment(data: IPortraitSegmentDeleteReq): Promise<IResult<{ success: boolean }>> {
  return request<{ success: boolean }>({
    url: '/user-analysis/portrait/segment/delete',
    method: 'post',
    data,
  })
}

export function listPortraitTemplates(data: IPortraitTemplateListReq): Promise<IResult<IPortraitTemplateListRes>> {
  return request<IPortraitTemplateListRes>({
    url: '/user-analysis/portrait/template/list',
    method: 'post',
    data,
  })
}

export function getPortraitTemplateDetail(data: IPortraitTemplateDetailReq): Promise<IResult<IPortraitTemplateDetail>> {
  return request<IPortraitTemplateDetail>({
    url: '/user-analysis/portrait/template/detail',
    method: 'post',
    data,
  })
}

export function createPortraitTemplate(data: IPortraitTemplateCreateReq): Promise<IResult<IPortraitTemplateDetail>> {
  return request<IPortraitTemplateDetail>({
    url: '/user-analysis/portrait/template/create',
    method: 'post',
    data,
  })
}

export function updatePortraitTemplate(data: IPortraitTemplateUpdateReq): Promise<IResult<IPortraitTemplateDetail>> {
  return request<IPortraitTemplateDetail>({
    url: '/user-analysis/portrait/template/update',
    method: 'post',
    data,
  })
}

export function deletePortraitTemplate(data: IPortraitTemplateDeleteReq): Promise<IResult<{ success: boolean }>> {
  return request<{ success: boolean }>({
    url: '/user-analysis/portrait/template/delete',
    method: 'post',
    data,
  })
}

export function savePortraitReport(data: IPortraitReportSaveReq): Promise<IResult<IPortraitReportDetail>> {
  return request<IPortraitReportDetail>({
    url: '/user-analysis/portrait/report/save',
    method: 'post',
    data,
    timeout: LONG_QUERY_TIMEOUT,
  })
}

export function listPortraitReports(data: IPortraitReportListReq): Promise<IResult<IPortraitReportListRes>> {
  return request<IPortraitReportListRes>({
    url: '/user-analysis/portrait/report/list',
    method: 'post',
    data,
  })
}

export function getPortraitReportDetail(data: IPortraitReportDetailReq): Promise<IResult<IPortraitReportDetail>> {
  return request<IPortraitReportDetail>({
    url: '/user-analysis/portrait/report/detail',
    method: 'post',
    data,
  })
}

export function updatePortraitReport(data: IPortraitReportUpdateReq): Promise<IResult<IPortraitReportDetail>> {
  return request<IPortraitReportDetail>({
    url: '/user-analysis/portrait/report/update',
    method: 'post',
    data,
    timeout: LONG_QUERY_TIMEOUT,
  })
}

export function recalculatePortraitReport(data: IPortraitReportRecalculateReq): Promise<IResult<IPortraitQueryRes>> {
  return request<IPortraitQueryRes>({
    url: '/user-analysis/portrait/report/recalculate',
    method: 'post',
    data,
    timeout: LONG_QUERY_TIMEOUT,
  })
}

export function deletePortraitReport(data: IPortraitReportDeleteReq): Promise<IResult<{ success: boolean }>> {
  return request<{ success: boolean }>({
    url: '/user-analysis/portrait/report/delete',
    method: 'post',
    data,
  })
}

export function submitPortraitDownload(data: IPortraitDownloadReq): Promise<IResult<ISubmitDownloadTaskRes>> {
  return request<ISubmitDownloadTaskRes>({
    url: '/user-analysis/portrait/download',
    method: 'post',
    data,
    timeout: 60000,
  })
}

export function queryPortraitDownloadTask(data: IQueryDownloadTaskReq): Promise<IResult<IQueryDownloadTaskRes>> {
  return request<IQueryDownloadTaskRes>({
    url: '/user-analysis/portrait/download/task',
    method: 'post',
    data,
    timeout: 30000,
  })
}
