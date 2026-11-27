import request from '@/lib/request'
import {
  IUserPropertyAnalysisReq,
  IUserPropertyAnalysisRes,
  IUserPropertyListItem,
} from '@probe-x/shared-types/src'

export function getUserPropertyList(appId?: string) {
  return request<IUserPropertyListItem[]>({
    url: '/user-analysis/property/list/simple',
    method: 'get',
    params: appId ? { appId } : {},
  })
}

export function submitQueryTask(data: IUserPropertyAnalysisReq) {
  return request<IUserPropertyAnalysisRes>({
    url: '/user-analysis/property/query',
    method: 'post',
    data,
  })
}
