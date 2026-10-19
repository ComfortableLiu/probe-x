import { IAttributionAnalysisFilter } from "./common"

/**
 * LTV 营收事件配置
 */
export interface ILtvRevenueEvent {
  // 营收事件名
  eventName: string
  // 金额属性（数值型属性列名，如 price、amount）
  valueProperty: string
  // 事件筛选条件
  filters?: IAttributionAnalysisFilter[]
  // 营收系数（利润比例，0-1，默认 1。如 iOS 渠道抽成 30% 时填 0.7）
  coefficient?: number
}

/**
 * LTV 分析请求入参
 */
export interface ILtvAnalysisReq {
  // 初始事件（同一用户多次触发只计入最早那天所属队列）
  initialEvent: {
    eventName: string
    filters?: IAttributionAnalysisFilter[]
  }
  // 营收事件列表（可多个，结果含各事件指标与总计）
  revenueEvents: ILtvRevenueEvent[]
  // 时间范围（初始事件发生的时间范围，营收事件会向后延展最大窗口天数）
  timeRange: [`${string}-${string}-${string}`, `${string}-${string}-${string}`]
  // LTV 窗口列表（0 表示当日，如 [0, 1, 3, 7, 30]；窗口 w 指 [初始日期, 初始日期 + w 天]）
  ltvWindows: number[]
  // 维度（按用户首次初始事件的属性值分组，单分组口径）
  dimension?: string[]
  // 全局筛选
  globalFilters?: IAttributionAnalysisFilter[]
}

/**
 * 单个窗口的 LTV 指标（金额单位为营收事件金额属性单位）
 */
export interface ILtvWindowMetrics {
  // ARPU：阶段累计人均值 = 窗口内累计营收 ÷ 初始人数
  arpu: number
  // 总营收：窗口内累计营收（Σ 金额属性 × 营收系数）
  totalRevenue: number
  // 日营收：第 w 天当天营收
  dailyRevenue: number
  // 日营收人数：第 w 天当天有营收行为的去重用户数
  dailyRevenueUsers: number
  // 累计营收人数：窗口内有营收行为的去重用户数
  cumulativeRevenueUsers: number
  // ARPPU：窗口内累计营收 ÷ 累计营收人数
  arppu: number
  // 日新增营收人数：首次营收日期恰好为初始日期 + w 天的用户数
  newRevenueUsers: number
}

/**
 * 单个队列的 LTV 数据
 */
export interface ILtvCohortData {
  // 初始日期（用户最早初始事件日期）
  cohortDate: string
  // 初始人数（该日期最早触发初始事件的去重用户数）
  initialUsers: number
  // 各窗口数据；metrics 的 key 为事件标识（event_0/event_1/...）或 total（各事件合并口径）
  windows: Array<{
    day: number
    metrics: Record<string, ILtvWindowMetrics>
  }>
  // 维度值（如果有分组）
  dimensionValues?: Record<string, string>
}

/**
 * LTV 分析响应
 */
export interface ILtvAnalysisRes {
  // 营收事件定义（不含 total，前端可自增「总计」项）
  events: Array<{
    key: string
    eventName: string
    valueProperty: string
  }>
  // 队列数据
  cohorts: ILtvCohortData[]
  // 合计数据（人数/金额跨队列求和，ARPU/ARPPU 按求和后分子分母相除；未成熟窗口剔除未成熟队列）
  summary: {
    initialUsers: number
    windows: Array<{
      day: number
      metrics: Record<string, ILtvWindowMetrics>
    }>
  }
}
