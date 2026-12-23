import { MetaPropertyType } from '../../../../../../libs/shared-types/src'
import type {
  CompareType,
  IAttributionAnalysisFilter,
  IPortraitValueGrouping,
  IUserPropertyListItem,
  IUserPropertyNumericBucket,
} from '../../../../../../libs/shared-types/src'

export interface ISqlSession {
  params: Record<string, any>
  seq: number
}

export const TIMEZONE = 'Asia/Shanghai'

const MAX_NUMERIC_BUCKETS = 20
const MAX_REGEX_LENGTH = 200
const VALID_NUMERIC_MODES = ['DEFAULT', 'DISCRETE', 'CUSTOM']
const VALID_DATE_GRANULARITIES = ['NONE', 'DAY', 'WEEK', 'MONTH', 'YEAR']
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/
const EVENT_COLUMN_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/

export function createSqlSession(): ISqlSession {
  return { params: {}, seq: 0 }
}

export function bindParam(session: ISqlSession, prefix: string, value: any, chType: string): string {
  const cleaned = String(prefix || 'p').replace(/[^a-zA-Z0-9_]/g, '_')
  const safePrefix = /^[a-zA-Z_]/.test(cleaned) ? cleaned : `_${cleaned}`
  let key = ''
  do {
    session.seq += 1
    key = `${safePrefix}_${session.seq}`
  } while (Object.prototype.hasOwnProperty.call(session.params, key))
  session.params[key] = value
  return `{${key}:${chType}}`
}

export function pickUsedParams(sql: string, params: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = {}
  const seen = new Set<string>()
  for (const match of String(sql || '').matchAll(/\{([a-zA-Z0-9_]+):[^{}]*\}/g)) {
    const key = match[1]
    if (seen.has(key)) continue
    seen.add(key)
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      result[key] = params[key]
    }
  }
  return result
}

function formatDateParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const dt = new Date(Date.UTC(year, month - 1, day))
  dt.setUTCFullYear(year)
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day
}

export function addCalendarDays(dateStr: string, days: number): string {
  if (!isValidDateOnly(dateStr)) throw new Error(`日期必须是合法的 YYYY-MM-DD：${dateStr}`)
  if (!Number.isInteger(days)) throw new Error('偏移天数必须是整数')
  const year = Number(dateStr.slice(0, 4))
  const month = Number(dateStr.slice(5, 7))
  const day = Number(dateStr.slice(8, 10))
  const dt = new Date(Date.UTC(year, month - 1, day + days))
  return formatDateParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

export function getYesterdayDateStr(now?: Date): string {
  const base = now ?? new Date()
  const beijingNow = new Date(base.getTime() + 8 * 60 * 60 * 1000)
  const yesterday = new Date(Date.UTC(
    beijingNow.getUTCFullYear(),
    beijingNow.getUTCMonth(),
    beijingNow.getUTCDate() - 1,
  ))
  return formatDateParts(yesterday.getUTCFullYear(), yesterday.getUTCMonth() + 1, yesterday.getUTCDate())
}

export function validateDateRange(range: unknown, maxEndDate?: string): [string, string] {
  if (!Array.isArray(range) || range.length !== 2) {
    throw new Error('时间范围必须是包含起止两个日期的数组')
  }
  const [start, end] = range
  if (!isValidDateOnly(start) || !isValidDateOnly(end)) {
    throw new Error('起止日期必须是合法的 YYYY-MM-DD 日期')
  }
  if (start > end) throw new Error('开始日期不能晚于结束日期')
  if (maxEndDate !== undefined) {
    if (!isValidDateOnly(maxEndDate)) throw new Error('截止日期 maxEndDate 必须是合法的 YYYY-MM-DD 日期')
    if (end > maxEndDate) {
      throw new Error('行为数据按离线清洗统计至昨日（T+1），结束日期不能晚于昨天')
    }
  }
  return [start, end]
}

export function buildServiceTimeCondition(session: ISqlSession, timeRange: [string, string]): string {
  const [start, end] = validateDateRange(timeRange)
  const startParam = bindParam(session, 'start_time', `${start} 00:00:00.000`, 'String')
  const endParam = bindParam(session, 'end_time', `${addCalendarDays(end, 1)} 00:00:00.000`, 'String')
  return `\`$service_time\` >= toDateTime64(${startParam}, 3, '${TIMEZONE}') AND \`$service_time\` < toDateTime64(${endParam}, 3, '${TIMEZONE}')`
}

export function buildLatestUsersSubquery(
  opts: { appId?: string; profileAsOf?: string },
  session: ISqlSession,
): string {
  const options = opts || {}
  const conditions: string[] = []
  if (options.appId !== undefined) {
    if (typeof options.appId !== 'string' || !options.appId.trim()) {
      throw new Error('appId 必须是非空字符串')
    }
    const appParam = bindParam(session, 'app_id', options.appId.trim(), 'String')
    conditions.push(`app_id = ${appParam}`)
  }
  if (options.profileAsOf !== undefined) {
    if (!isValidDateOnly(options.profileAsOf)) {
      throw new Error(`profileAsOf 必须是合法的 YYYY-MM-DD 日期：${options.profileAsOf}`)
    }
    const snapshotParam = bindParam(
      session,
      'profile_as_of',
      `${addCalendarDays(options.profileAsOf, 1)} 00:00:00.000`,
      'String',
    )
    conditions.push(`updated_at < toDateTime64(${snapshotParam}, 3, '${TIMEZONE}')`)
  }
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''
  return `SELECT app_id, user_id, argMax(profile_json, (updated_at, event_id)) AS profile_json, argMax(web_site, (updated_at, event_id)) AS web_site FROM \`probe_x\`.\`users\`${where} GROUP BY app_id, user_id`
}

export function buildBaseUsersSubquery(
  opts: { appId?: string; profileAsOf?: string },
  session: ISqlSession,
): string {
  const latest = buildLatestUsersSubquery(opts, session)
  return `SELECT app_id, user_id, web_site, profile_json, concat(app_id, '|', user_id) AS user_key, concat(web_site, '|', user_id) AS event_match_key FROM (${latest}) AS latest_u`
}

export function buildSampledUserSetSubquery(
  userSetSql: string,
  sampleRate: number | undefined,
  session: ISqlSession,
): string {
  if (typeof userSetSql !== 'string' || !userSetSql.trim()) {
    throw new Error('用户集 SQL 不能为空')
  }
  if (sampleRate === undefined || sampleRate === 1) return userSetSql
  if (typeof sampleRate !== 'number' || !Number.isFinite(sampleRate) || sampleRate <= 0 || sampleRate > 1) {
    throw new Error('抽样比例必须是 (0, 1] 之间的有限数字')
  }
  const threshold = Math.round(sampleRate * 10000)
  if (threshold < 1) throw new Error('抽样比例过低，请提高抽样比例')
  const rateParam = bindParam(session, 'sample_rate', threshold, 'UInt32')
  return `SELECT user_key, event_match_key, app_id, user_id, web_site FROM (${userSetSql}) AS su WHERE cityHash64(user_key) % 10000 < ${rateParam}`
}

export interface IProfileValueExpr {
  value: string
  valid: string
  raw: string
  stringValue: string
}

export function profilePropertyExpr(
  profileJsonExpr: string,
  property: IUserPropertyListItem,
  session: ISqlSession,
): IProfileValueExpr {
  if (!property || typeof property.propertyName !== 'string' || !property.propertyName) {
    throw new Error('用户属性不存在或尚未上报')
  }
  if (property.typeConflict) {
    throw new Error(`用户属性 ${property.propertyName} 存在类型冲突，暂不能分析`)
  }
  const keyParam = bindParam(session, 'property_key', property.propertyName, 'String')
  const raw = `JSONExtractRaw(${profileJsonExpr}, ${keyParam})`
  const stringValue = `JSONExtractString(${profileJsonExpr}, ${keyParam})`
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

function isDateOnlyString(value: string): boolean {
  return DATE_ONLY_RE.test(value)
}

function filterValueParam(
  value: any,
  propertyType: MetaPropertyType,
  session: ISqlSession,
  prefix: string,
): string {
  if (propertyType === MetaPropertyType.NUMBER || propertyType === MetaPropertyType.FLOAT) {
    if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'object') {
      throw new Error('数值筛选值必须是有效数字')
    }
    const stringValue = String(value).trim()
    if (!stringValue || !Number.isFinite(Number(stringValue))) {
      throw new Error('数值筛选值必须是有效数字')
    }
    if (propertyType === MetaPropertyType.NUMBER) {
      if (!/^-?\d+$/.test(stringValue)) throw new Error('整数属性的筛选值必须是整数')
      return bindParam(session, prefix, stringValue, 'Int64')
    }
    return bindParam(session, prefix, stringValue, 'Float64')
  }

  if (propertyType === MetaPropertyType.BOOLEAN) {
    const booleanMap = new Map<any, number>([
      [true, 1],
      [false, 0],
      [1, 1],
      [0, 0],
      ['true', 1],
      ['false', 0],
      ['1', 1],
      ['0', 0],
    ])
    if (!booleanMap.has(value)) throw new Error('布尔筛选值只能是 0 或 1')
    return bindParam(session, prefix, booleanMap.get(value), 'UInt8')
  }

  if (propertyType === MetaPropertyType.DATE) {
    if (typeof value !== 'string' || !value.trim()) throw new Error('日期筛选值无效')
    return bindParam(session, prefix, value.trim(), 'String')
  }

  if (value === null || value === undefined || typeof value === 'object') {
    throw new Error('字符串筛选值无效')
  }
  return bindParam(session, prefix, String(value), 'String')
}

function buildEqualClause(
  expr: IProfileValueExpr,
  propertyType: MetaPropertyType,
  value: any,
  negate: boolean,
  session: ISqlSession,
): string {
  const values = Array.isArray(value) ? value : [value]
  if (!values.length) throw new Error('筛选值不能为空')

  if (propertyType === MetaPropertyType.DATE) {
    const clauses = values.map(item => {
      if (typeof item !== 'string') throw new Error('日期筛选值无效')
      const param = filterValueParam(item, MetaPropertyType.DATE, session, 'filter_date')
      return isDateOnlyString(item)
        ? `toDate(${expr.value}, '${TIMEZONE}') = toDate(${param}, '${TIMEZONE}')`
        : `${expr.value} = parseDateTime64BestEffortOrNull(${param}, 3, '${TIMEZONE}')`
    })
    return negate
      ? `NOT (${clauses.join(' OR ')})`
      : `(${clauses.join(' OR ')})`
  }

  const params = values.map(item => filterValueParam(item, propertyType, session, 'filter_equal'))
  return `${expr.value} ${negate ? 'NOT IN' : 'IN'} (${params.join(', ')})`
}

function buildRangeClause(
  expr: IProfileValueExpr,
  propertyType: MetaPropertyType,
  value: any,
  session: ISqlSession,
): string {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new Error('区间筛选必须包含两个值')
  }
  if (propertyType === MetaPropertyType.DATE) {
    const [start, end] = value
    if (typeof start !== 'string' || typeof end !== 'string') throw new Error('日期区间值无效')
    const startParam = filterValueParam(start, MetaPropertyType.DATE, session, 'filter_range_start')
    const endParam = filterValueParam(end, MetaPropertyType.DATE, session, 'filter_range_end')
    const startExpr = `parseDateTime64BestEffortOrNull(${startParam}, 3, '${TIMEZONE}')`
    const endExpr = `parseDateTime64BestEffortOrNull(${endParam}, 3, '${TIMEZONE}')`
    return isDateOnlyString(end)
      ? `${expr.value} >= ${startExpr} AND ${expr.value} < ${endExpr} + INTERVAL 1 DAY`
      : `${expr.value} BETWEEN ${startExpr} AND ${endExpr}`
  }
  if (propertyType !== MetaPropertyType.NUMBER && propertyType !== MetaPropertyType.FLOAT) {
    throw new Error('只有数值和日期属性支持区间筛选')
  }
  const startParam = filterValueParam(value[0], propertyType, session, 'filter_range_start')
  const endParam = filterValueParam(value[1], propertyType, session, 'filter_range_end')
  return `${expr.value} BETWEEN ${startParam} AND ${endParam}`
}

function buildContainsClause(
  expr: IProfileValueExpr,
  propertyType: MetaPropertyType,
  value: any,
  negate: boolean,
  session: ISqlSession,
): string {
  if (
    propertyType !== MetaPropertyType.STRING
    && propertyType !== MetaPropertyType.NUMBER
    && propertyType !== MetaPropertyType.FLOAT
  ) {
    throw new Error('当前属性类型不支持包含筛选')
  }
  const values = Array.isArray(value) ? value : [value]
  if (!values.length) throw new Error('包含筛选值不能为空')
  const stringExpr = propertyType === MetaPropertyType.STRING ? expr.value : `toString(${expr.value})`
  const clauses = values.map(item => {
    const param = filterValueParam(String(item), MetaPropertyType.STRING, session, 'filter_contains')
    return `position(${stringExpr}, ${param}) > 0`
  })
  return negate
    ? `(${clauses.map(clause => `NOT ${clause}`).join(' AND ')})`
    : `(${clauses.join(' OR ')})`
}

function buildFilterWithExpr(
  filter: IAttributionAnalysisFilter,
  propertyType: MetaPropertyType,
  expr: IProfileValueExpr,
  session: ISqlSession,
): string {
  if (!filter || typeof filter !== 'object' || Array.isArray(filter)) {
    throw new Error('筛选条件必须是对象')
  }
  if (typeof filter.compareType !== 'string' || !filter.compareType) {
    throw new Error('筛选比较方式不能为空')
  }
  if (filter.propertyValue === undefined) throw new Error('筛选值不能为空')

  let clause: string
  switch (filter.compareType as CompareType) {
    case 'EQUAL':
      clause = buildEqualClause(expr, propertyType, filter.propertyValue, false, session)
      break
    case 'NOT_EQUAL':
      clause = buildEqualClause(expr, propertyType, filter.propertyValue, true, session)
      break
    case 'GREATER_THAN':
    case 'GREATER_THAN_OR_EQUAL':
    case 'LESS_THAN':
    case 'LESS_THAN_OR_EQUAL': {
      if (propertyType !== MetaPropertyType.NUMBER && propertyType !== MetaPropertyType.FLOAT) {
        throw new Error('大小比较只支持数值属性')
      }
      const operators: Record<string, string> = {
        GREATER_THAN: '>',
        GREATER_THAN_OR_EQUAL: '>=',
        LESS_THAN: '<',
        LESS_THAN_OR_EQUAL: '<=',
      }
      const param = filterValueParam(filter.propertyValue, propertyType, session, 'filter_compare')
      clause = `${expr.value} ${operators[filter.compareType]} ${param}`
      break
    }
    case 'RANGE':
      clause = buildRangeClause(expr, propertyType, filter.propertyValue, session)
      break
    case 'CONTAINS':
      clause = buildContainsClause(expr, propertyType, filter.propertyValue, false, session)
      break
    case 'NOT_CONTAINS':
      clause = buildContainsClause(expr, propertyType, filter.propertyValue, true, session)
      break
    case 'REGEX': {
      if (propertyType !== MetaPropertyType.STRING) throw new Error('正则筛选只支持字符串属性')
      if (typeof filter.propertyValue !== 'string' || !filter.propertyValue) throw new Error('正则表达式不能为空')
      if (filter.propertyValue.length > MAX_REGEX_LENGTH) {
        throw new Error(`正则表达式不能超过 ${MAX_REGEX_LENGTH} 个字符`)
      }
      try {
        new RegExp(filter.propertyValue)
      } catch {
        throw new Error('正则表达式不合法')
      }
      const param = filterValueParam(filter.propertyValue, MetaPropertyType.STRING, session, 'filter_regex')
      clause = `match(${expr.value}, ${param})`
      break
    }
    default:
      throw new Error(`不支持的比较方式：${filter.compareType}`)
  }

  return `(${expr.valid} AND (${clause}))`
}

export interface IPropertyColumns {
  profile: string
  userId: string
}

export function buildUserPropertyFilterSql(
  filter: IAttributionAnalysisFilter,
  property: IUserPropertyListItem,
  session: ISqlSession,
  cols: IPropertyColumns,
): string {
  if (!cols || typeof cols.profile !== 'string' || typeof cols.userId !== 'string') {
    throw new Error('用户属性列映射不合法')
  }
  if (filter && filter.propertyName === 'user_id') {
    const expr: IProfileValueExpr = {
      value: cols.userId,
      valid: `${cols.userId} IS NOT NULL`,
      raw: cols.userId,
      stringValue: cols.userId,
    }
    return buildFilterWithExpr(filter, MetaPropertyType.STRING, expr, session)
  }
  if (!property || !property.propertyName) {
    throw new Error(`用户属性不存在或尚未上报：${filter?.propertyName || '(空属性名)'}`)
  }
  if (property.typeConflict) {
    throw new Error(`用户属性存在类型冲突，暂不能分析：${property.propertyName}`)
  }
  const expr = profilePropertyExpr(cols.profile, property, session)
  return buildFilterWithExpr(filter, property.propertyType, expr, session)
}

export interface IEventPropertyMeta {
  propertyName: string
  propertyType: MetaPropertyType
}

export function eventColumnPropertyExpr(
  property: IEventPropertyMeta,
  session: ISqlSession,
): { expr: IProfileValueExpr; col: string } {
  if (!property || typeof property.propertyName !== 'string' || !EVENT_COLUMN_NAME_RE.test(property.propertyName)) {
    throw new Error(`事件属性名不合法：${property?.propertyName ?? ''}`)
  }
  const col = `\`${property.propertyName}\``
  const stringValue = `toString(${col})`
  return {
    expr: {
      value: col,
      valid: `${col} IS NOT NULL`,
      stringValue,
      raw: stringValue,
    },
    col,
  }
}

export function buildEventFilterSql(
  filter: IAttributionAnalysisFilter,
  property: IEventPropertyMeta,
  session: ISqlSession,
): string {
  if (!property || !Object.values(MetaPropertyType).includes(property.propertyType)) {
    throw new Error(`事件属性类型不受支持：${property?.propertyName || ''}`)
  }
  const { expr } = eventColumnPropertyExpr(property, session)
  return buildFilterWithExpr(filter, property.propertyType, expr, session)
}

export function validateNumericBuckets(buckets: IUserPropertyNumericBucket[]): void {
  if (!Array.isArray(buckets) || buckets.length === 0) {
    throw new Error('自定义数值分组至少需要一个区间')
  }
  if (buckets.length > MAX_NUMERIC_BUCKETS) {
    throw new Error(`自定义数值分组最多 ${MAX_NUMERIC_BUCKETS} 个区间`)
  }

  buckets.forEach(bucket => {
    if (!bucket || typeof bucket !== 'object' || (bucket.min === null && bucket.max === null)) {
      throw new Error('数值区间至少需要一个边界')
    }
    if (bucket.min !== null && (typeof bucket.min !== 'number' || !Number.isFinite(bucket.min))) {
      throw new Error('数值区间下端必须是有效数字')
    }
    if (bucket.max !== null && (typeof bucket.max !== 'number' || !Number.isFinite(bucket.max))) {
      throw new Error('数值区间上端必须是有效数字')
    }
    if (bucket.min !== null && bucket.max !== null && bucket.min !== undefined && bucket.max !== undefined && bucket.min >= bucket.max) {
      throw new Error('数值区间上端必须大于下端')
    }
  })

  for (let left = 0; left < buckets.length; left++) {
    for (let right = left + 1; right < buckets.length; right++) {
      const a = buckets[left]
      const b = buckets[right]
      const overlaps = (a.min === null || b.max === null || a.min < b.max)
        && (b.min === null || a.max === null || b.min < a.max)
      if (overlaps) throw new Error('自定义数值区间不能重叠')
    }
  }
}

export function numericBucketLabel(bucket: IUserPropertyNumericBucket): string {
  return bucket.label?.trim() || `[${bucket.min ?? '-∞'}, ${bucket.max ?? '+∞'})`
}

export interface IBucketSqlExprs {
  keyExpr: string
  labelExpr: string
}

export function buildNumericBucketExprs(
  valueExpr: string,
  buckets: IUserPropertyNumericBucket[],
  session: ISqlSession,
  opts?: { skipValidation?: boolean },
): IBucketSqlExprs {
  if (!opts?.skipValidation) {
    validateNumericBuckets(buckets)
  } else if (!Array.isArray(buckets) || !buckets.length || buckets.length > MAX_NUMERIC_BUCKETS) {
    throw new Error('数值分组区间数量不合法')
  }

  const keyParts = [`${valueExpr} IS NULL`, `'__unknown__'`]
  const labelParts = [`${valueExpr} IS NULL`, bindParam(session, 'bucket_label', '未知', 'String')]

  buckets.forEach((bucket, bucketIndex) => {
    const conditions: string[] = []
    if (bucket.min !== null && bucket.min !== undefined) {
      conditions.push(`${valueExpr} >= ${bindParam(session, 'bucket_min', String(bucket.min), 'Float64')}`)
    }
    if (bucket.max !== null && bucket.max !== undefined) {
      conditions.push(`${valueExpr} < ${bindParam(session, 'bucket_max', String(bucket.max), 'Float64')}`)
    }
    const cond = conditions.length ? conditions.join(' AND ') : '1 = 1'
    keyParts.push(cond, `'r_${bucketIndex}'`)
    labelParts.push(cond, bindParam(session, 'bucket_label', numericBucketLabel(bucket), 'String'))
  })

  keyParts.push(`'__other__'`)
  labelParts.push(bindParam(session, 'bucket_label', '其他', 'String'))

  return {
    keyExpr: `multiIf(${keyParts.join(', ')})`,
    labelExpr: `multiIf(${labelParts.join(', ')})`,
  }
}

export function buildPropertyGroupingExprs(
  valueExpr: string,
  stringValueExpr: string,
  propertyType: MetaPropertyType,
  grouping: IPortraitValueGrouping,
  session: ISqlSession,
  resolvedBuckets?: IUserPropertyNumericBucket[],
): IBucketSqlExprs {
  const mode = grouping?.numericMode || 'DEFAULT'
  if (!VALID_NUMERIC_MODES.includes(mode)) {
    throw new Error(`不支持的数值分组方式：${mode}`)
  }
  const dateGranularity = grouping?.dateGranularity || 'NONE'

  if (propertyType === MetaPropertyType.NUMBER || propertyType === MetaPropertyType.FLOAT) {
    if (dateGranularity !== 'NONE') throw new Error('只有日期属性支持日期粒度分组')
    if (mode === 'CUSTOM') {
      return buildNumericBucketExprs(valueExpr, grouping.numericBuckets || [], session)
    }
    if (mode === 'DEFAULT') {
      if (!Array.isArray(resolvedBuckets) || resolvedBuckets.length === 0) {
        throw new Error('数值默认区间尚未完成分桶计算')
      }
      return buildNumericBucketExprs(valueExpr, resolvedBuckets, session, { skipValidation: true })
    }
    return {
      keyExpr: `multiIf(${valueExpr} IS NULL, '__unknown__', concat('n_', toString(${valueExpr})))`,
      labelExpr: `multiIf(${valueExpr} IS NULL, ${bindParam(session, 'group_label', '未知', 'String')}, toString(${valueExpr}))`,
    }
  }

  if (mode === 'CUSTOM') throw new Error('只有数值属性支持自定义数值区间')
  const unknownLabel = bindParam(session, 'group_label', '未知', 'String')

  if (propertyType === MetaPropertyType.BOOLEAN) {
    if (dateGranularity !== 'NONE') throw new Error('只有日期属性支持日期粒度分组')
    return {
      keyExpr: `multiIf(${valueExpr} IS NULL, '__unknown__', concat('b_', toString(${valueExpr})))`,
      labelExpr: `multiIf(${valueExpr} IS NULL, ${unknownLabel}, ${valueExpr} = 1, ${bindParam(session, 'group_label', '是', 'String')}, ${bindParam(session, 'group_label', '否', 'String')})`,
    }
  }

  if (propertyType === MetaPropertyType.STRING) {
    if (dateGranularity !== 'NONE') throw new Error('只有日期属性支持日期粒度分组')
    return {
      keyExpr: `multiIf(${valueExpr} IS NULL, '__unknown__', concat('s_', ${valueExpr}))`,
      labelExpr: `multiIf(${valueExpr} IS NULL, ${unknownLabel}, ${valueExpr})`,
    }
  }

  if (propertyType === MetaPropertyType.DATE) {
    if (!VALID_DATE_GRANULARITIES.includes(dateGranularity)) {
      throw new Error(`不支持的日期粒度：${dateGranularity}`)
    }
    let formatted = stringValueExpr
    if (dateGranularity === 'DAY') {
      formatted = `formatDateTime(${valueExpr}, '%Y-%m-%d', '${TIMEZONE}')`
    } else if (dateGranularity === 'WEEK') {
      formatted = `formatDateTime(toStartOfWeek(${valueExpr}, 1, '${TIMEZONE}'), '%Y-%m-%d', '${TIMEZONE}')`
    } else if (dateGranularity === 'MONTH') {
      formatted = `formatDateTime(${valueExpr}, '%Y-%m', '${TIMEZONE}')`
    } else if (dateGranularity === 'YEAR') {
      formatted = `formatDateTime(${valueExpr}, '%Y', '${TIMEZONE}')`
    }
    return {
      keyExpr: `multiIf(${valueExpr} IS NULL, '__unknown__', concat('d_', ${formatted}))`,
      labelExpr: `multiIf(${valueExpr} IS NULL, ${unknownLabel}, ${formatted})`,
    }
  }

  throw new Error(`不支持的属性类型：${propertyType}`)
}

export function buildDefaultNumericBuckets(
  quantiles: number[],
  opts?: { integerOnly?: boolean; nonNegativeInteger?: boolean },
): IUserPropertyNumericBucket[] {
  const finite = (Array.isArray(quantiles) ? quantiles : [])
    .filter(v => typeof v === 'number' && Number.isFinite(v))

  if (opts?.nonNegativeInteger === true) {
    const b = Array.from(new Set(
      finite.filter(v => v > 0).map(v => Math.ceil(v)),
    )).sort((a, c) => a - c)

    if (b.length === 0) return [{ min: null, max: 1, label: '0' }]

    const result: IUserPropertyNumericBucket[] = [{
      min: null,
      max: b[0],
      label: b[0] === 1 ? '0' : `0-${b[0] - 1}`,
    }]
    for (let j = 0; j < b.length; j++) {
      if (j < b.length - 1) {
        const label = b[j + 1] - b[j] === 1 ? String(b[j]) : `${b[j]}-${b[j + 1] - 1}`
        result.push({ min: b[j], max: b[j + 1], label })
      } else {
        result.push({ min: b[j], max: null, label: `≥ ${b[j]}` })
      }
    }
    return result
  }

  const b = Array.from(new Set(
    finite.map(v => opts?.integerOnly ? Math.round(v) : Number(v.toPrecision(4))),
  )).sort((a, c) => a - c)

  if (b.length === 0) return [{ min: null, max: null, label: '全部' }]
  if (b.length === 1) {
    const v = b[0]
    return [
      { min: null, max: v, label: `< ${v}` },
      { min: v, max: null, label: `≥ ${v}` },
    ]
  }

  const result: IUserPropertyNumericBucket[] = [{ min: null, max: b[0] }]
  for (let i = 1; i < b.length; i++) {
    result.push({ min: b[i - 1], max: b[i] })
  }
  result.push({ min: b[b.length - 1], max: null })
  return result
}
