import { ILtvAnalysisReq, ILtvAnalysisRes, ILtvRevenueEvent } from "@probe-x/shared-types/src"

export type LtvWindowMode = 'all' | 'key'

export interface IDataAnalysisLtvState {
  // 数据更新时间
  updateTime?: Date
  // 现在查询出来的数据
  data?: ILtvAnalysisRes
  // 本次查询使用的参数快照：图表/表格据此渲染，避免配置项变更后结果区实时跟随
  querySnapshot?: IQuery
}

// url参数
export interface IQuery {
  // 初始事件（同一用户多次触发只计入最早那天所属队列）
  initialEvent?: ILtvAnalysisReq['initialEvent']
  // 营收事件列表
  revenueEvents?: ILtvRevenueEvent[]
  // 时间范围
  timeRange?: ILtvAnalysisReq['timeRange']
  // LTV 窗口列表，0 表示当日
  ltvWindows?: number[]
  // 窗口选择模式，仅用于页面展示，提交请求前会移除
  windowMode?: LtvWindowMode
  // 数据维度
  dimension?: string[]
  // 全局筛选
  globalFilters?: ILtvAnalysisReq['globalFilters']
}
