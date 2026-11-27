import {
  IAttributionAnalysisFilter,
  IUserPropertyAnalysisReq,
  IUserPropertyDimension,
  IUserPropertyListItem,
  IUserPropertyMetric,
  IUserPropertyNumericBucket,
  MAX_USER_PROPERTY_DIMENSIONS,
  MetaPropertyType,
  USER_PROPERTY_METRIC_ALIAS,
  userPropertyDimensionAlias,
} from "@probe-x/shared-types/src"
import { ISqlGenerateResult } from "@src/api/data-analysis/type"

const MAX_GROUP_ROWS = 1000
const MAX_NUMERIC_BUCKETS = 20
const MAX_FILTERS = 20
const MAX_REGEX_LENGTH = 200
const TIMEZONE = 'Asia/Shanghai'

interface IBuildContext {
  params: Record<string, any>
  indexRef: { value: number }
}

interface IPropertyExpression {
  value: string
  valid: string
  raw: string
  stringValue: string
}

function nextIndex(ctx: IBuildContext): number {
  ctx.indexRef.value += 1
  return ctx.indexRef.value
}

function addParam(ctx: IBuildContext, key: string, value: any, type: string): string {
  ctx.params[key] = value
  return `{${key}:${type}}`
}

function metadataMap(metadata: IUserPropertyListItem[]): Map<string, IUserPropertyListItem> {
  const result = new Map<string, IUserPropertyListItem>()
  ;(metadata || []).forEach(item => result.set(item.propertyName, item))
  if (!result.has('user_id')) {
    result.set('user_id', {
      propertyName: 'user_id',
      propertyType: MetaPropertyType.STRING,
      isBuiltin: true,
    })
  }
  return result
}

function resolveProperty(propertyName: string, metadata: Map<string, IUserPropertyListItem>): IUserPropertyListItem {
  const property = metadata.get(propertyName)
  if (!property) {
    throw new Error(`用户属性不存在或尚未上报：${propertyName || '(空属性名)'}`)
  }
  if (property.typeConflict) {
    throw new Error(`用户属性 ${propertyName} 存在类型冲突，暂不能分析`)
  }
  return property
}

function propertyExpression(
  property: IUserPropertyListItem,
  ctx: IBuildContext,
): IPropertyExpression {
  const keyParam = addParam(ctx, `property_${nextIndex(ctx)}`, property.propertyName, 'String')
  const raw = `JSONExtractRaw(profile_json, ${keyParam})`
  const stringValue = `JSONExtractString(profile_json, ${keyParam})`
  let value: string

  switch (property.propertyType) {
    case MetaPropertyType.STRING:
      value = `if(startsWith(${raw}, '"'), ${stringValue}, NULL)`
      break
    case MetaPropertyType.NUMBER:
      value = `toInt64OrNull(${raw})`
      break
    case MetaPropertyType.FLOAT:
      value = `toFloat64OrNull(${raw})`
      break
    case MetaPropertyType.BOOLEAN:
      value = `if(${raw} = 'true', 1, if(${raw} = 'false', 0, NULL))`
      break
    case MetaPropertyType.DATE:
      value = `parseDateTime64BestEffortOrNull(${stringValue}, 3, '${TIMEZONE}')`
      break
    default:
      throw new Error(`不支持的属性类型：${property.propertyType}`)
  }

  return {
    value,
    valid: `${value} IS NOT NULL`,
    raw,
    stringValue,
  }
}

function latestUsersCte(req: IUserPropertyAnalysisReq, ctx: IBuildContext): string {
  let where = ''
  if (req.appId !== undefined) {
    if (typeof req.appId !== 'string' || !req.appId.trim()) {
      throw new Error('appId 必须是非空字符串')
    }
    addParam(ctx, 'app_id', req.appId, 'String')
    where = 'WHERE app_id = {app_id:String}'
  }

  return `latest_users AS (
    SELECT app_id, user_id, argMax(profile_json, (updated_at, event_id)) AS profile_json
    FROM \`probe_x\`.\`users\`
    ${where}
    GROUP BY app_id, user_id
  )`
}

function metricExpression(
  metric: IUserPropertyMetric,
  metadata: Map<string, IUserPropertyListItem>,
  ctx: IBuildContext,
): string {
  if (!metric || typeof metric.type !== 'string') {
    throw new Error('请选择分析指标')
  }
  if (metric.type === 'USER_COUNT') {
    return 'uniqExact((app_id, user_id))'
  }

  const property = resolveProperty(metric.propertyName || '', metadata)
  const expression = propertyExpression(property, ctx)
  if (metric.type === 'DISTINCT_COUNT') {
    return `uniqExactIf(${expression.value}, ${expression.valid})`
  }

  if (!['SUM', 'AVG', 'MAX', 'MIN'].includes(metric.type)) {
    throw new Error(`不支持的分析指标：${metric.type}`)
  }
  if (![MetaPropertyType.NUMBER, MetaPropertyType.FLOAT].includes(property.propertyType)) {
    throw new Error(`${metric.type} 只支持数值类型属性`)
  }

  const aggregate = `${metric.type.toLowerCase()}If(${expression.value}, ${expression.valid})`
  return `if(countIf(${expression.valid}) = 0, NULL, ${aggregate})`
}

function validateNumericBuckets(buckets: IUserPropertyNumericBucket[]) {
  if (!Array.isArray(buckets) || buckets.length === 0) {
    throw new Error('自定义数值分组至少需要一个区间')
  }
  if (buckets.length > MAX_NUMERIC_BUCKETS) {
    throw new Error(`自定义数值分组最多 ${MAX_NUMERIC_BUCKETS} 个区间`)
  }

  buckets.forEach(bucket => {
    if (!bucket || (bucket.min === null && bucket.max === null)) {
      throw new Error('数值区间至少需要一个边界')
    }
    if (bucket.min !== null && !Number.isFinite(bucket.min)) throw new Error('数值区间下端必须是有效数字')
    if (bucket.max !== null && !Number.isFinite(bucket.max)) throw new Error('数值区间上端必须是有效数字')
    if (bucket.min !== null && bucket.max !== null && bucket.min >= bucket.max) {
      throw new Error('数值区间上端必须大于下端')
    }
  })

  for (let left = 0; left < buckets.length; left++) {
    for (let right = left + 1; right < buckets.length; right++) {
      const a = buckets[left]
      const b = buckets[right]
      const overlaps = (a.min === null || b.max === null || a.min < b.max) &&
        (b.min === null || a.max === null || b.min < a.max)
      if (overlaps) throw new Error('自定义数值区间不能重叠')
    }
  }
}

function bucketLabel(bucket: IUserPropertyNumericBucket): string {
  return bucket.label?.trim() || `[${bucket.min ?? '-∞'}, ${bucket.max ?? '+∞'})`
}

function numericBucketDimension(
  dimensionIndex: number,
  buckets: IUserPropertyNumericBucket[],
  ctx: IBuildContext,
): string {
  validateNumericBuckets(buckets)
  const valueAlias = `dim_value_${dimensionIndex}`
  const cases = buckets.map((bucket, bucketIndex) => {
    const conditions = [`${valueAlias} IS NOT NULL`]
    if (bucket.min !== null) {
      const minParam = addParam(ctx, `bucket_${dimensionIndex}_min_${bucketIndex}`, bucket.min, 'Float64')
      conditions.push(`${valueAlias} >= ${minParam}`)
    }
    if (bucket.max !== null) {
      const maxParam = addParam(ctx, `bucket_${dimensionIndex}_max_${bucketIndex}`, bucket.max, 'Float64')
      conditions.push(`${valueAlias} < ${maxParam}`)
    }
    const labelParam = addParam(ctx, `bucket_${dimensionIndex}_label_${bucketIndex}`, bucketLabel(bucket), 'String')
    return `WHEN ${conditions.join(' AND ')} THEN ${labelParam}`
  })
  return `CASE ${cases.join(' ')} WHEN ${valueAlias} IS NOT NULL THEN '其他' ELSE NULL END`
}

function normalizeDimensions(
  dimensions: IUserPropertyDimension[],
  metadata: Map<string, IUserPropertyListItem>,
  ctx: IBuildContext,
) {
  if (!Array.isArray(dimensions)) return []
  if (dimensions.length > MAX_USER_PROPERTY_DIMENSIONS) {
    throw new Error(`最多支持 ${MAX_USER_PROPERTY_DIMENSIONS} 个分组维度`)
  }

  const seen = new Set<string>()
  return dimensions.map((dimension, index) => {
    const property = resolveProperty(dimension.propertyName, metadata)
    if (seen.has(property.propertyName)) throw new Error(`分组维度不能重复：${property.propertyName}`)
    seen.add(property.propertyName)

    const expression = propertyExpression(property, ctx)
    const numeric = [MetaPropertyType.NUMBER, MetaPropertyType.FLOAT].includes(property.propertyType)
    const dateGranularity = dimension.dateGranularity || 'NONE'
    let baseValue = expression.value
    let resultValue = `dim_value_${index}`

    if (property.propertyType === MetaPropertyType.DATE) {
      if (!['NONE', 'DAY', 'WEEK', 'MONTH', 'YEAR'].includes(dateGranularity)) {
        throw new Error(`不支持的日期汇总方式：${dateGranularity}`)
      }
      if (dateGranularity === 'NONE') {
        baseValue = `if(${expression.valid}, ${expression.stringValue}, NULL)`
      } else {
        const formats = {
          DAY: '%Y-%m-%d',
          WEEK: '%Y-%m-%d',
          MONTH: '%Y-%m',
          YEAR: '%Y',
        }
        const dateValue = dateGranularity === 'WEEK'
          ? `toStartOfWeek(dim_value_${index}, 1, '${TIMEZONE}')`
          : `dim_value_${index}`
        resultValue = `formatDateTime(${dateValue}, '${formats[dateGranularity]}', '${TIMEZONE}')`
      }
    } else if (dimension.dateGranularity && dimension.dateGranularity !== 'NONE') {
      throw new Error('只有日期属性可以设置日期汇总方式')
    }

    if (dimension.numericMode === 'CUSTOM') {
      if (!numeric) throw new Error('只有数值属性可以自定义数值区间')
      resultValue = numericBucketDimension(index, dimension.numericBuckets || [], ctx)
    } else if (dimension.numericMode && dimension.numericMode !== 'RAW') {
      throw new Error(`不支持的数值分组方式：${dimension.numericMode}`)
    }

    return {
      base: `${baseValue} AS dim_value_${index}`,
      select: `${resultValue} AS ${userPropertyDimensionAlias(index)}`,
      alias: userPropertyDimensionAlias(index),
    }
  })
}

function filterValueParam(
  value: any,
  propertyType: MetaPropertyType,
  ctx: IBuildContext,
  prefix: string,
): string {
  const key = `${prefix}_${nextIndex(ctx)}`
  if ([MetaPropertyType.NUMBER, MetaPropertyType.FLOAT].includes(propertyType)) {
    if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'object') {
      throw new Error('数值筛选值必须是有效数字')
    }
    const stringValue = String(value).trim()
    if (!stringValue || !Number.isFinite(Number(stringValue))) {
      throw new Error('数值筛选值必须是有效数字')
    }
    if (propertyType === MetaPropertyType.NUMBER) {
      if (!/^-?\d+$/.test(stringValue)) throw new Error('整数属性的筛选值必须是整数')
      return addParam(ctx, key, stringValue, 'Int64')
    }
    return addParam(ctx, key, stringValue, 'Float64')
  }
  if (propertyType === MetaPropertyType.BOOLEAN) {
    const booleanValues = new Map<any, number>([
      [true, 1],
      [false, 0],
      [1, 1],
      [0, 0],
      ['1', 1],
      ['0', 0],
      ['true', 1],
      ['false', 0],
    ])
    if (!booleanValues.has(value)) throw new Error('布尔筛选值只能是 0 或 1')
    return addParam(ctx, key, booleanValues.get(value), 'UInt8')
  }
  if (propertyType === MetaPropertyType.DATE) {
    if (typeof value !== 'string' || !value.trim()) throw new Error('日期筛选值不能为空')
    return addParam(ctx, key, value, 'String')
  }
  if (value === null || value === undefined || typeof value === 'object') {
    throw new Error('字符串筛选值无效')
  }
  return addParam(ctx, key, String(value), 'String')
}

function isDateOnly(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function dateEquals(expression: IPropertyExpression, value: string, ctx: IBuildContext): string {
  const param = filterValueParam(value, MetaPropertyType.DATE, ctx, 'filter_date_equal')
  if (isDateOnly(value)) {
    return `toDate(${expression.value}, '${TIMEZONE}') = toDate(${param}, '${TIMEZONE}')`
  }
  return `${expression.value} = parseDateTime64BestEffortOrNull(${param}, 3, '${TIMEZONE}')`
}

function buildEqualFilter(
  expression: IPropertyExpression,
  propertyType: MetaPropertyType,
  value: any,
  negate: boolean,
  ctx: IBuildContext,
): string {
  const values = Array.isArray(value) ? value : [value]
  if (!values.length) throw new Error('筛选值不能为空')

  if (propertyType === MetaPropertyType.DATE) {
    const clauses = values.map(item => {
      if (typeof item !== 'string') throw new Error('日期筛选值无效')
      return dateEquals(expression, item, ctx)
    })
    return negate
      ? `NOT (${clauses.join(' OR ')})`
      : `(${clauses.join(' OR ')})`
  }

  const params = values.map(item => filterValueParam(item, propertyType, ctx, 'filter_equal'))
  return `${expression.value} ${negate ? 'NOT IN' : 'IN'} (${params.join(', ')})`
}

function buildRangeFilter(
  expression: IPropertyExpression,
  propertyType: MetaPropertyType,
  value: any,
  ctx: IBuildContext,
): string {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new Error('区间筛选必须包含两个值')
  }
  if (propertyType === MetaPropertyType.DATE) {
    const [start, end] = value
    if (typeof start !== 'string' || typeof end !== 'string') throw new Error('日期区间值无效')
    const startParam = filterValueParam(start, propertyType, ctx, 'filter_range_start')
    const endParam = filterValueParam(end, propertyType, ctx, 'filter_range_end')
    const startExpr = `parseDateTime64BestEffortOrNull(${startParam}, 3, '${TIMEZONE}')`
    const endExpr = `parseDateTime64BestEffortOrNull(${endParam}, 3, '${TIMEZONE}')`
    return isDateOnly(end)
      ? `${expression.value} >= ${startExpr} AND ${expression.value} < ${endExpr} + INTERVAL 1 DAY`
      : `${expression.value} BETWEEN ${startExpr} AND ${endExpr}`
  }
  if (![MetaPropertyType.NUMBER, MetaPropertyType.FLOAT].includes(propertyType)) {
    throw new Error('只有数值和日期属性支持区间筛选')
  }
  const startParam = filterValueParam(value[0], propertyType, ctx, 'filter_range_start')
  const endParam = filterValueParam(value[1], propertyType, ctx, 'filter_range_end')
  return `${expression.value} BETWEEN ${startParam} AND ${endParam}`
}

function buildContainsFilter(
  expression: IPropertyExpression,
  propertyType: MetaPropertyType,
  value: any,
  negate: boolean,
  ctx: IBuildContext,
): string {
  if (![MetaPropertyType.STRING, MetaPropertyType.NUMBER, MetaPropertyType.FLOAT].includes(propertyType)) {
    throw new Error('当前属性类型不支持包含筛选')
  }
  const values = Array.isArray(value) ? value : [value]
  if (!values.length) throw new Error('包含筛选值不能为空')
  const stringExpression = propertyType === MetaPropertyType.STRING ? expression.value : `toString(${expression.value})`
  const clauses = values.map(item => {
    const param = filterValueParam(String(item), MetaPropertyType.STRING, ctx, 'filter_contains')
    return `position(${stringExpression}, ${param}) > 0`
  })
  return negate ? `(${clauses.map(clause => `NOT ${clause}`).join(' AND ')})` : `(${clauses.join(' OR ')})`
}

function buildFilter(
  filter: IAttributionAnalysisFilter,
  metadata: Map<string, IUserPropertyListItem>,
  ctx: IBuildContext,
): string {
  const property = resolveProperty(filter.propertyName, metadata)
  const expression = propertyExpression(property, ctx)
  let clause: string

  switch (filter.compareType) {
    case 'EQUAL':
      clause = buildEqualFilter(expression, property.propertyType, filter.propertyValue, false, ctx)
      break
    case 'NOT_EQUAL':
      clause = buildEqualFilter(expression, property.propertyType, filter.propertyValue, true, ctx)
      break
    case 'GREATER_THAN':
    case 'GREATER_THAN_OR_EQUAL':
    case 'LESS_THAN':
    case 'LESS_THAN_OR_EQUAL': {
      if (![MetaPropertyType.NUMBER, MetaPropertyType.FLOAT].includes(property.propertyType)) {
        throw new Error('大小比较只支持数值属性')
      }
      const operators = {
        GREATER_THAN: '>',
        GREATER_THAN_OR_EQUAL: '>=',
        LESS_THAN: '<',
        LESS_THAN_OR_EQUAL: '<=',
      }
      const param = filterValueParam(filter.propertyValue, property.propertyType, ctx, 'filter_compare')
      clause = `${expression.value} ${operators[filter.compareType]} ${param}`
      break
    }
    case 'RANGE':
      clause = buildRangeFilter(expression, property.propertyType, filter.propertyValue, ctx)
      break
    case 'CONTAINS':
      clause = buildContainsFilter(expression, property.propertyType, filter.propertyValue, false, ctx)
      break
    case 'NOT_CONTAINS':
      clause = buildContainsFilter(expression, property.propertyType, filter.propertyValue, true, ctx)
      break
    case 'REGEX': {
      if (property.propertyType !== MetaPropertyType.STRING) throw new Error('正则筛选只支持字符串属性')
      if (typeof filter.propertyValue !== 'string' || !filter.propertyValue) throw new Error('正则表达式不能为空')
      if (filter.propertyValue.length > MAX_REGEX_LENGTH) throw new Error(`正则表达式不能超过 ${MAX_REGEX_LENGTH} 个字符`)
      try {
        new RegExp(filter.propertyValue)
      } catch {
        throw new Error(`正则表达式不合法：${filter.propertyValue}`)
      }
      const param = filterValueParam(filter.propertyValue, MetaPropertyType.STRING, ctx, 'filter_regex')
      clause = `match(${expression.value}, ${param})`
      break
    }
    default:
      throw new Error(`不支持的比较方式：${filter.compareType}`)
  }

  return `(${expression.valid} AND (${clause}))`
}

function whereClause(
  filters: IAttributionAnalysisFilter[],
  metadata: Map<string, IUserPropertyListItem>,
  ctx: IBuildContext,
): string {
  if (!Array.isArray(filters) || filters.length === 0) return ''
  if (filters.length > MAX_FILTERS) throw new Error(`最多支持 ${MAX_FILTERS} 个筛选条件`)
  return `WHERE ${filters.map(filter => buildFilter(filter, metadata, ctx)).join(' AND ')}`
}

function buildResult(req: IUserPropertyAnalysisReq, metadata: IUserPropertyListItem[], grouped: boolean): ISqlGenerateResult {
  const ctx: IBuildContext = { params: {}, indexRef: { value: 0 } }
  try {
    if (!req || typeof req !== 'object') throw new Error('查询参数不能为空')
    const properties = metadataMap(metadata)
    const latest = latestUsersCte(req, ctx)
    const metric = metricExpression(req.metric, properties, ctx)
    const dimensions = grouped ? normalizeDimensions(req.dimensions, properties, ctx) : []
    const where = whereClause(req.filters || [], properties, ctx)

    if (!grouped) {
      return {
        sql: `WITH ${latest}\nSELECT ${metric} AS ${USER_PROPERTY_METRIC_ALIAS}\nFROM latest_users\n${where}`,
        params: ctx.params,
      }
    }

    if (dimensions.length === 0) throw new Error('分组查询至少需要一个维度')
    const prepared = `prepared_users AS (\nSELECT *, ${dimensions.map(item => item.base).join(', ')}\nFROM latest_users\n)`
    const aliases = dimensions.map(item => item.alias)
    return {
      sql: `WITH ${latest},\n${prepared}\nSELECT ${dimensions.map(item => item.select).join(', ')}, ${metric} AS ${USER_PROPERTY_METRIC_ALIAS}\nFROM prepared_users\n${where}\nGROUP BY ${aliases.join(', ')}\nORDER BY ${USER_PROPERTY_METRIC_ALIAS} DESC NULLS LAST\nLIMIT ${MAX_GROUP_ROWS + 1}`,
      params: ctx.params,
    }
  } catch (error) {
    return { sql: '', params: {}, error: (error as Error).message }
  }
}

export function generateUserPropertyAnalysisSql(
  req: IUserPropertyAnalysisReq,
  metadata: IUserPropertyListItem[],
): ISqlGenerateResult {
  return buildResult(req, metadata, true)
}

export function generateUserPropertySummarySql(
  req: IUserPropertyAnalysisReq,
  metadata: IUserPropertyListItem[],
): ISqlGenerateResult {
  return buildResult(req, metadata, false)
}
