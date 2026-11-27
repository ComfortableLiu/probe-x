import { MetaPropertyType } from "../../entity"
import { IAttributionAnalysisFilter } from "../data-analysis/common"

export const USER_PROFILE_EVENT_NAME = '$user_profile_set'
export const USER_PROPERTY_METRIC_ALIAS = 'metric_value'
export const MAX_USER_PROPERTY_DIMENSIONS = 5

export type UserPropertyMetricType = 'USER_COUNT' | 'DISTINCT_COUNT' | 'SUM' | 'AVG' | 'MAX' | 'MIN'
export type UserPropertyNumericMode = 'RAW' | 'CUSTOM'
export type UserPropertyDateGranularity = 'NONE' | 'DAY' | 'WEEK' | 'MONTH' | 'YEAR'

export interface IUserPropertyMetric {
  type: UserPropertyMetricType
  propertyName?: string
  propertyType?: MetaPropertyType
}

export interface IUserPropertyNumericBucket {
  min: number | null
  max: number | null
  label?: string
}

export interface IUserPropertyDimension {
  propertyName: string
  propertyType: MetaPropertyType
  numericMode?: UserPropertyNumericMode
  numericBuckets?: IUserPropertyNumericBucket[]
  dateGranularity?: UserPropertyDateGranularity
}

export interface IUserPropertyAnalysisReq {
  appId?: string
  metric: IUserPropertyMetric
  filters?: IAttributionAnalysisFilter[]
  dimensions: IUserPropertyDimension[]
}

export type IUserPropertyAnalysisValue = string | number | boolean | null

export interface IUserPropertyAnalysisRow {
  [key: string]: IUserPropertyAnalysisValue
}

export interface IUserPropertyAnalysisRes {
  rows: IUserPropertyAnalysisRow[]
  summary: {
    [USER_PROPERTY_METRIC_ALIAS]: string | number | null
  }
  truncated: boolean
}

export interface IUserPropertyListItem {
  propertyName: string
  propertyType: MetaPropertyType
  isBuiltin?: boolean
  typeConflict?: boolean
}

export function userPropertyDimensionAlias(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_USER_PROPERTY_DIMENSIONS) {
    throw new Error(`用户属性分析维度索引必须为 0-${MAX_USER_PROPERTY_DIMENSIONS - 1}`)
  }
  return `dim_${index}`
}
