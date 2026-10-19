import { ILtvAnalysisReq, ILtvAnalysisRes, IQueryDownloadTaskReq, IQueryDownloadTaskRes, ISubmitDownloadTaskRes } from "@probe-x/shared-types/src"
import request from "@/lib/request"

// 提交数据查询
export async function submitQueryTask(data: ILtvAnalysisReq) {
  return request<ILtvAnalysisRes>({
    url: '/data-analysis/ltv/query',
    method: 'post',
    data,
  })
}

// 提交下载数据任务
export function submitDownloadTask(data: ILtvAnalysisReq) {
  return request<ISubmitDownloadTaskRes>({
    url: '/data-analysis/ltv/download',
    method: 'post',
    data,
  })
}

// 查询下载任务情况
export function queryDownloadTask(data: IQueryDownloadTaskReq) {
  return request<IQueryDownloadTaskRes>({
    url: '/data-analysis/ltv/download/task',
    method: 'post',
    data,
  })
}
