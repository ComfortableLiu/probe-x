import {
  IUserPropertyAnalysisReq,
  IUserPropertyAnalysisRes,
  IUserPropertyAnalysisValue,
  IUserPropertyListItem,
  IUserPropertyMetric,
  MAX_USER_PROPERTY_DIMENSIONS,
  MetaPropertyType,
} from '@probe-x/shared-types/src'

const METRIC_LABELS = {
  USER_COUNT: '用户数',
  DISTINCT_COUNT: '去重数',
  SUM: '总和',
  AVG: '均值',
  MAX: '最大值',
  MIN: '最小值',
}

export function normalizeUserPropertyQuery(query: Partial<IUserPropertyAnalysisReq>): IUserPropertyAnalysisReq {
  return {
    ...query,
    metric: query.metric || { type: 'USER_COUNT' },
    filters: query.filters || [],
    dimensions: query.dimensions || [],
  }
}

export function getUserPropertyMetricLabel(metric: IUserPropertyMetric): string {
  if (metric.type === 'USER_COUNT') return METRIC_LABELS.USER_COUNT
  return `${metric.propertyName || '未选择属性'} ${METRIC_LABELS[metric.type] || ''}`.trim()
}

export function formatDimensionValue(value: IUserPropertyAnalysisValue | undefined): string {
  if (value === null || value === undefined) return '空值'
  if (value === '') return '空字符串'
  if (typeof value === 'boolean') return value ? '真' : '假'
  return String(value)
}

export function formatMetricValue(value: string | number | null | undefined): string {
  return value === null || value === undefined ? '-' : String(value)
}

function hasFilterValue(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0 && value.every(item => hasFilterValue(item))
  if (value === 0 || value === false) return true
  return value !== null && value !== undefined && String(value).trim() !== ''
}

export function validateUserPropertyQuery(
  query: IUserPropertyAnalysisReq,
  properties: IUserPropertyListItem[],
): string {
  const propertyMap = new Map(properties.map(item => [item.propertyName, item]))
  const resolveProperty = (propertyName?: string) => {
    const property = propertyMap.get(propertyName || '')
    if (!property) return { error: '请选择已上报的用户属性' }
    if (property.typeConflict) return { error: `属性 ${propertyName} 存在类型冲突，暂不能分析` }
    return { property }
  }

  if (query.metric.type !== 'USER_COUNT') {
    const { property, error } = resolveProperty(query.metric.propertyName)
    if (error) return error
    if (['SUM', 'AVG', 'MAX', 'MIN'].includes(query.metric.type) &&
      ![MetaPropertyType.NUMBER, MetaPropertyType.FLOAT].includes(property.propertyType)) {
      return '总和、均值、最大值和最小值只支持数值属性'
    }
  }

  if (query.dimensions.length > MAX_USER_PROPERTY_DIMENSIONS) {
    return `最多支持 ${MAX_USER_PROPERTY_DIMENSIONS} 个分组维度`
  }
  const dimensionNames = new Set<string>()
  for (const dimension of query.dimensions) {
    const { property, error } = resolveProperty(dimension.propertyName)
    if (error) return error
    if (dimensionNames.has(property.propertyName)) return '分组维度不能重复'
    dimensionNames.add(property.propertyName)

    if (dimension.numericMode === 'CUSTOM') {
      if (![MetaPropertyType.NUMBER, MetaPropertyType.FLOAT].includes(property.propertyType)) {
        return '只有数值属性支持自定义区间'
      }
      const buckets = dimension.numericBuckets || []
      if (!buckets.length || buckets.length > 20) return '自定义区间数量应为 1-20 个'
      for (const bucket of buckets) {
        if (bucket.min === null && bucket.max === null) return '数值区间至少需要一个边界'
        if (bucket.min !== null && bucket.max !== null && bucket.min >= bucket.max) {
          return '数值区间上端必须大于下端'
        }
      }
      for (let left = 0; left < buckets.length; left++) {
        for (let right = left + 1; right < buckets.length; right++) {
          const a = buckets[left]
          const b = buckets[right]
          if ((a.min === null || b.max === null || a.min < b.max) &&
            (b.min === null || a.max === null || b.min < a.max)) {
            return '自定义数值区间不能重叠'
          }
        }
      }
    }

    if (property.propertyType !== MetaPropertyType.DATE &&
      dimension.dateGranularity && dimension.dateGranularity !== 'NONE') {
      return '只有日期属性可以设置日期汇总方式'
    }
  }

  for (const filter of query.filters || []) {
    const { error } = resolveProperty(filter.propertyName)
    if (error) return error
    if (!filter.compareType || !hasFilterValue(filter.propertyValue)) return '请完善用户筛选条件'
  }
  return ''
}

function toChartNumber(value: string | number | boolean | null): number | null {
  if (value === null || typeof value === 'boolean') return null
  const numberValue = Number(value)
  if (!Number.isFinite(numberValue)) return null
  if (Number.isInteger(numberValue) && !Number.isSafeInteger(numberValue)) {
    return null
  }
  return numberValue
}

export interface IUserPropertyChartModel {
  type: 'line' | 'bar'
  xValues: string[]
  yValues: Array<number | null>
  hasUnsafeValues: boolean
}

export function buildUserPropertyChartModel(
  data: IUserPropertyAnalysisRes,
  query: IUserPropertyAnalysisReq,
): IUserPropertyChartModel {
  const dimension = query.dimensions[0]
  const xValues: string[] = []
  const yValues: Array<number | null> = []
  let hasUnsafeValues = false

  const rows = dimension.propertyType === MetaPropertyType.DATE
    ? [...data.rows].sort((left, right) => {
      if (left.dim_0 === null || left.dim_0 === undefined) {
        return right.dim_0 === null || right.dim_0 === undefined ? 0 : 1
      }
      if (right.dim_0 === null || right.dim_0 === undefined) return -1
      return String(left.dim_0).localeCompare(String(right.dim_0))
    })
    : data.rows

  rows.forEach(row => {
    xValues.push(formatDimensionValue(row.dim_0))
    const rawValue = row.metric_value
    const numberValue = toChartNumber(rawValue)
    if (rawValue !== null && numberValue === null) hasUnsafeValues = true
    yValues.push(numberValue)
  })

  return {
    type: dimension.propertyType === MetaPropertyType.DATE ? 'line' : 'bar',
    xValues,
    yValues,
    hasUnsafeValues,
  }
}
