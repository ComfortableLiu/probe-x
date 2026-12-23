import type {
  IPortraitAudienceRule,
  IPortraitFeature,
  IPortraitQueryReq,
  IPortraitQueryRes,
  PortraitDimensionConfig,
  PortraitTgiBaselineSource,
  PortraitChartType,
  PortraitSortRule,
  PortraitViewMode,
  IUserPortraitAppItem,
  IUserPropertyListItem,
  IPortraitBucketDef,
  IPortraitMetricValue,
  IPortraitDimensionResult,
} from '@probe-x/shared-types/src'

export interface IPortraitAudienceDraft {
  localId: string
  name: string
  source: 'RULE' | 'SEGMENT'
  segmentId?: string
  rule: IPortraitAudienceRule
}

export interface IPortraitDraft {
  appId?: string
  sampleRate: number
  profileAsOf?: string
  enableTgi: boolean
  tgiBaseline: PortraitTgiBaselineSource
  target: IPortraitAudienceDraft
  comparisons: IPortraitAudienceDraft[]
  dimensions: PortraitDimensionConfig[]
}

export interface IAudienceEstimateState {
  totalUsers?: number
  sampledUsers?: number
  loading?: boolean
  error?: string
}

export interface IUserPortraitAnalysisState {
  appList: IUserPortraitAppItem[]
  appListLoading: boolean
  propertyList: IUserPropertyListItem[]
  propertyListLoading: boolean
  draft: IPortraitDraft
  estimates: Record<string, IAudienceEstimateState>
  loading: boolean
  result?: IPortraitQueryRes
  querySnapshot?: IPortraitQueryReq
  queryDraftSnapshot?: IPortraitDraft
  updateTime?: Date
  activeReportId?: string
  activeReportName?: string
  activeReportDataAsOf?: string
  features: IPortraitFeature[]
}

export interface ISelectedBucketRow {
  bucket: IPortraitBucketDef
  isSyntheticOther: boolean
  metrics: Record<string, IPortraitMetricValue>
  baselineMetric?: { count: number; ratio: number }
}

export interface ICardViewModel {
  dimensionId: string
  kind: 'PROPERTY' | 'CROSS' | 'BEHAVIOR'
  title: string
  effectiveChartType: PortraitChartType
  fallbackApplied: boolean
  viewMode: PortraitViewMode
  ratioBaseLabel: string
  ratiosMayExceedTotal: boolean
  crowds: Array<{ crowdId: string; name: string; role: 'TARGET' | 'COMPARISON' }>
  buckets: IPortraitBucketDef[]
  rows: ISelectedBucketRow[]
  crossMatrix?: {
    rows: IPortraitBucketDef[]
    columns: IPortraitBucketDef[]
    cells: Record<string, IPortraitMetricValue>
  }
}

export interface ISignificantFeatureItem {
  featureKey: string
  dimension: PortraitDimensionConfig
  dimensionResult: IPortraitDimensionResult
  bucket?: IPortraitBucketDef
  rowBucket?: IPortraitBucketDef
  columnBucket?: IPortraitBucketDef
  title: string
  ratio: number
  baselineRatio?: number
  tgi: number
  count: number
  canAdd: boolean
  addDisabledReason?: string
}
