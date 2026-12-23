import { MetaPropertyType } from "../../entity"
import { IAttributionAnalysisFilter } from "../data-analysis/common"
import { BehaviorAggregator, AggregatorCompareType, ConditionLogic, SegmentConditionType } from "../data-analysis/segment"
import { IUserPropertyNumericBucket, UserPropertyDateGranularity } from "./property"

export const MAX_PORTRAIT_COMPARISONS = 5
export const MAX_PORTRAIT_PROPERTY_DIMENSIONS = 12
export const MAX_PORTRAIT_CROSS_DIMENSIONS = 1
export const MAX_PORTRAIT_BEHAVIOR_DIMENSIONS = 6
export const MAX_PORTRAIT_NUMERIC_BUCKETS = 20
export const MAX_PORTRAIT_RETURNED_BUCKETS = 100
export const MAX_PORTRAIT_CROSS_AXIS_BUCKETS = 15
export const MAX_PORTRAIT_CROSS_AXIS_LIMIT = 50
export const DEFAULT_PORTRAIT_TOP_N = 20
export const PORTRAIT_LOW_SAMPLE_THRESHOLD = 30

export type PortraitScope = 'PERSONAL' | 'PUBLIC'
export type PortraitChartType = 'COLUMN' | 'BAR' | 'TABLE' | 'HEATMAP' | 'DONUT' | 'PIE'
export type PortraitViewMode = 'INDEPENDENT' | 'MERGED'
export type PortraitSortRule = 'DEFAULT' | 'RATIO_DESC' | 'RATIO_ASC' | 'TGI_DESC' | 'TGI_ASC' | 'COUNT_DESC' | 'LABEL_ASC'
export type PortraitNumericMode = 'DEFAULT' | 'DISCRETE' | 'CUSTOM'
export type PortraitFeatureBucketKind = 'VALUE' | 'RANGE' | 'UNKNOWN' | 'OTHER'

export interface IPortraitBehaviorCondition {
  type: SegmentConditionType.BEHAVIOR
  eventName: string
  filters?: IAttributionAnalysisFilter[]
  aggregator: BehaviorAggregator
  metricPropertyName?: string
  compareType?: AggregatorCompareType
  compareValue?: number
  // YYYY-MM-DD 闭区间
  timeRange: [string, string]
}

export interface IPortraitPropertyCondition {
  type: SegmentConditionType.PROPERTY
  filter: IAttributionAnalysisFilter
}

export type IPortraitRuleCondition = IPortraitBehaviorCondition | IPortraitPropertyCondition

export interface IPortraitRuleGroup {
  logic: ConditionLogic
  conditions: IPortraitRuleCondition[]
}

// 条件组之间为 AND，组内按 logic 组合
export interface IPortraitAudienceRule {
  conditionGroups: IPortraitRuleGroup[]
  appId?: string
  profileAsOf?: string
}

export type PortraitAudienceSource =
  | { type: 'RULE'; rule: IPortraitAudienceRule }
  | { type: 'SEGMENT'; segmentId: string }

export type PortraitTgiBaselineSource = PortraitAudienceSource | { type: 'ALL' }

export interface IPortraitNumericGrouping {
  numericMode: PortraitNumericMode
  numericBuckets?: IUserPropertyNumericBucket[]
}

export type IPortraitValueGrouping = IPortraitNumericGrouping & {
  dateGranularity?: UserPropertyDateGranularity
}

export interface IPortraitCardDisplayConfig {
  chartType: PortraitChartType
  viewMode: PortraitViewMode
  sortRule: PortraitSortRule
  topN: number
  showTgi: boolean
  metricMode?: 'RATIO' | 'TGI'
}

export interface IPortraitDimensionBase {
  id: string
  title?: string
  profileAsOf?: string
  display: IPortraitCardDisplayConfig
}

export type IPortraitPropertyDimension = IPortraitDimensionBase & IPortraitValueGrouping & {
  kind: 'PROPERTY'
  propertyName: string
  propertyType: MetaPropertyType
}

export type IPortraitCrossDimension = IPortraitDimensionBase & {
  kind: 'CROSS'
  rowProperty: { propertyName: string } & IPortraitValueGrouping
  columnProperty: { propertyName: string } & IPortraitValueGrouping
  crossAxisTopN?: number
}

export type IPortraitBehaviorDimensionBase = IPortraitDimensionBase & {
  kind: 'BEHAVIOR'
  eventName: string
  filters?: IAttributionAnalysisFilter[]
  timeRange: [string, string]
}

export type IPortraitBehaviorDimension = IPortraitBehaviorDimensionBase & (
  | ({ behaviorMode: 'BEHAVIOR_METRIC'; metric: 'COUNT' | 'SUM'; metricPropertyName?: string } & IPortraitNumericGrouping)
  | { behaviorMode: 'EVENT_PROPERTY'; propertyName: string; propertyType?: MetaPropertyType; valueMode: 'FIRST' | 'LAST' | 'REACH' }
)

export type PortraitDimensionConfig = IPortraitPropertyDimension | IPortraitCrossDimension | IPortraitBehaviorDimension

export interface IPortraitQueryReq {
  appId?: string
  target: PortraitAudienceSource
  comparisons?: PortraitAudienceSource[]
  dimensions: PortraitDimensionConfig[]
  sampleRate?: number
  profileAsOf?: string
  enableTgi?: boolean
  tgiBaseline?: PortraitTgiBaselineSource
}

export interface IPortraitBucketDef {
  key: string
  label: string
  kind: PortraitFeatureBucketKind
  sortOrder: number
  range?: { min: number | null; max: number | null }
}

export interface IPortraitMetricValue {
  count: number
  ratio: number
  crowdRatio?: number
  tgi: number | null
}

export interface IPortraitCrowdSeries {
  crowdId: string
  name: string
  role: 'TARGET' | 'COMPARISON'
  totalUsers: number
  sampledUsers: number
  denominator: number
  triggeredUsers?: number
  lowSample?: boolean
  values: Record<string, IPortraitMetricValue>
  cellValues?: Record<string, IPortraitMetricValue>
}

export interface IPortraitDimensionResult {
  dimensionId: string
  kind: 'PROPERTY' | 'CROSS' | 'BEHAVIOR'
  title: string
  buckets: IPortraitBucketDef[]
  rowBuckets?: IPortraitBucketDef[]
  columnBuckets?: IPortraitBucketDef[]
  series: IPortraitCrowdSeries[]
  baselineSummary?: {
    denominator: number
    lowSample?: boolean
    values: Record<string, IPortraitMetricValue>
    cellValues?: Record<string, IPortraitMetricValue>
  }
  ratioBaseLabel: string
  ratiosMayExceedTotal: boolean
  bucketsTruncated: boolean
  profileAsOf?: string
  error?: string
}

export interface IPortraitCrowdSummary {
  crowdId: string
  name: string
  role: 'TARGET' | 'COMPARISON'
  source: PortraitAudienceSource
  totalUsers: number
  sampledUsers: number
  warning?: string
}

export interface IPortraitQueryRes {
  queryId: string
  updateTime: string
  appId?: string
  dataEndDate: string
  profileAsOf?: string
  sampleRate: number
  tgiEnabled: boolean
  crowdSummaries: IPortraitCrowdSummary[]
  results: IPortraitDimensionResult[]
}

export interface IPortraitFeature {
  featureKey: string
  dimensionId: string
  dimensionKind: 'PROPERTY' | 'CROSS' | 'BEHAVIOR'
  title: string
  bucketLabel: string
  ratio: number
  baselineRatio?: number
  tgi: number
  count: number
  conditions: IPortraitRuleCondition[]
  profileAsOf?: string
}

export interface IUserPortraitAppItem {
  appId: string
  webSites: string[]
}

export interface IAudienceEstimateReq {
  appId?: string
  source: PortraitAudienceSource
  sampleRate?: number
  profileAsOf?: string
}

export interface IAudienceEstimateRes {
  totalUsers: number
  sampledUsers: number
  sampleRate: number
}

export interface IAudienceUsersReq {
  appId?: string
  source: PortraitAudienceSource
  sampleRate?: number
  profileAsOf?: string
  page?: number
  pageSize?: number
}

export interface IPortraitAudienceUser {
  userId: string
  appId: string
  webSite: string
  updatedAt: string
  properties: Record<string, unknown>
}

export interface IAudienceUsersRes {
  total: number
  page: number
  pageSize: number
  users: IPortraitAudienceUser[]
}

export interface IPortraitDownloadReq {
  reportId?: string
  request?: IPortraitQueryReq
}

export interface IPortraitSegmentItem {
  segmentId: string
  name: string
  description?: string | null
  appId?: string | null
  rule: IPortraitAudienceRule
  scope: PortraitScope
  status: 'READY' | 'CALCULATING' | 'FAILED'
  totalUsers: number
  snapshotId?: string | null
  dataEndDate?: string | null
  calculatedAt?: string | null
  lastError?: string | null
  creatorId: number
  creatorName: string
  createTime: string
  updateTime: string
}

export interface IPortraitSegmentListReq {
  keyword?: string
  scope?: 'ALL' | PortraitScope
  appId?: string
  page?: number
  pageSize?: number
}

export interface IPortraitSegmentListRes {
  list: IPortraitSegmentItem[]
  total: number
  page: number
  pageSize: number
}

export interface IPortraitSegmentDetailReq {
  segmentId: string
}

export interface IPortraitSegmentCreateReq {
  name: string
  description?: string
  scope?: PortraitScope
  rule: IPortraitAudienceRule
}

export interface IPortraitSegmentUpdateReq {
  segmentId: string
  name?: string
  description?: string
  scope?: PortraitScope
  rule?: IPortraitAudienceRule
}

export interface IPortraitSegmentRefreshReq {
  segmentId: string
  profileAsOf?: string
}

export interface IPortraitSegmentDeleteReq {
  segmentId: string
}

export interface IPortraitTemplateConfig {
  dimensions: PortraitDimensionConfig[]
  enableTgi?: boolean
  tgiBaseline?: PortraitTgiBaselineSource
  sampleRate?: number
  profileAsOf?: string
}

export interface IPortraitTemplateItem {
  templateId: string
  name: string
  description?: string | null
  scope: PortraitScope
  creatorId: number
  creatorName: string
  createTime: string
  updateTime: string
}

export type IPortraitTemplateDetail = IPortraitTemplateItem & {
  config: IPortraitTemplateConfig
}

export interface IPortraitTemplateListReq {
  keyword?: string
  scope?: 'ALL' | PortraitScope
  page?: number
  pageSize?: number
}

export interface IPortraitTemplateListRes {
  list: IPortraitTemplateItem[]
  total: number
  page: number
  pageSize: number
}

export interface IPortraitTemplateDetailReq {
  templateId: string
}

export interface IPortraitTemplateCreateReq {
  name: string
  description?: string
  scope?: PortraitScope
  config: IPortraitTemplateConfig
}

export interface IPortraitTemplateUpdateReq {
  templateId: string
  name?: string
  description?: string
  scope?: PortraitScope
  config?: IPortraitTemplateConfig
}

export interface IPortraitTemplateDeleteReq {
  templateId: string
}

export interface IPortraitReportItem {
  reportId: string
  name: string
  description?: string | null
  scope: PortraitScope
  creatorId: number
  creatorName: string
  dataAsOf: string
  createTime: string
  updateTime: string
}

export type IPortraitReportDetail = IPortraitReportItem & {
  request: IPortraitQueryReq
  result: IPortraitQueryRes
  crowdSnapshot?: Record<string, unknown>
}

export interface IPortraitReportListReq {
  keyword?: string
  scope?: 'ALL' | PortraitScope
  page?: number
  pageSize?: number
}

export interface IPortraitReportListRes {
  list: IPortraitReportItem[]
  total: number
  page: number
  pageSize: number
}

export interface IPortraitReportDetailReq {
  reportId: string
}

export interface IPortraitReportSaveReq {
  name: string
  description?: string
  scope?: PortraitScope
  request: IPortraitQueryReq
  result: IPortraitQueryRes
  crowdSnapshot?: Record<string, unknown>
}

export interface IPortraitReportUpdateReq {
  reportId: string
  name?: string
  description?: string
  scope?: PortraitScope
  request?: IPortraitQueryReq
  result?: IPortraitQueryRes
  crowdSnapshot?: Record<string, unknown>
}

export interface IPortraitReportRecalculateReq {
  reportId: string
}

export interface IPortraitReportDeleteReq {
  reportId: string
}
