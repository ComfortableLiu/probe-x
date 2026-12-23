import {
  MAX_PORTRAIT_BEHAVIOR_DIMENSIONS,
  MAX_PORTRAIT_COMPARISONS,
  MAX_PORTRAIT_CROSS_AXIS_BUCKETS,
  MAX_PORTRAIT_CROSS_AXIS_LIMIT,
  MAX_PORTRAIT_CROSS_DIMENSIONS,
  MAX_PORTRAIT_PROPERTY_DIMENSIONS,
  MetaPropertyType,
} from '../../../../../../libs/shared-types/src'
import type {
  IAttributionAnalysisFilter,
  IPortraitCrossDimension,
  IPortraitQueryReq,
  IPortraitValueGrouping,
  IUserPropertyListItem,
  IUserPropertyNumericBucket,
  PortraitDimensionConfig,
  PortraitNumericMode,
  UserPropertyDateGranularity,
} from '../../../../../../libs/shared-types/src'
import type { ISqlGenerateResult } from '../../data-analysis/type'
import {
  bindParam,
  buildEventFilterSql,
  buildLatestUsersSubquery,
  buildPropertyGroupingExprs,
  buildServiceTimeCondition,
  eventColumnPropertyExpr,
  getYesterdayDateStr,
  isValidDateOnly,
  pickUsedParams,
  profilePropertyExpr,
  validateDateRange,
  validateNumericBuckets,
} from './portrait-sql-utils'
import type { IBucketSqlExprs, IEventPropertyMeta, ISqlSession } from './portrait-sql-utils'
import { validateAudienceRule } from './audience-rule-sql-builder'

export { MAX_PORTRAIT_CROSS_AXIS_LIMIT }

export const PORTRAIT_BASELINE_CROWD_ID = '__baseline__'

const NUMERIC_MODES: PortraitNumericMode[] = ['DEFAULT', 'DISCRETE', 'CUSTOM']
const DATE_GRANULARITIES: UserPropertyDateGranularity[] = ['NONE', 'DAY', 'WEEK', 'MONTH', 'YEAR']
const EVENT_COLUMN_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/
const MAX_BEHAVIOR_FILTERS = 20
const MAX_EVENT_NAME_LENGTH = 255

export interface ICrowdSqlSource {
  crowdId: string
  userSetSql: string
}

export interface IDimensionBuildContext {
  sources: ICrowdSqlSource[]
  baselineSource?: ICrowdSqlSource
  defaultProfileAsOf?: string
  appId?: string
  userMeta: Map<string, IUserPropertyListItem>
  eventMeta: Map<string, IEventPropertyMeta>
  session: ISqlSession
  resolvedNumericBuckets?: Record<string, IUserPropertyNumericBucket[]>
  resolvedCrossAxes?: Record<string, { rowKeys: string[]; columnKeys: string[] }>
  now?: Date
  maxEndDate?: string
}

export type IDimensionSqlContext = IDimensionBuildContext

function isPlainObject(value: unknown): value is Record<string, any> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isNumericType(type: MetaPropertyType): boolean {
  return type === MetaPropertyType.NUMBER || type === MetaPropertyType.FLOAT
}

function assertValidProfileAsOf(value: unknown, label: string): void {
  if (value !== undefined && !isValidDateOnly(value)) {
    throw new Error(`${label} 必须是合法的 YYYY-MM-DD 日期`)
  }
}

function assertNonEmptyId(value: unknown, message: string): void {
  if (typeof value !== 'string' || !value.trim()) throw new Error(message)
}

function resolveUserMetaProperty(
  userMeta: Map<string, IUserPropertyListItem>,
  propertyName: unknown,
): IUserPropertyListItem {
  if (typeof propertyName !== 'string' || !propertyName) {
    throw new Error('用户属性名必须是非空字符串')
  }
  const property = userMeta.get(propertyName)
  if (!property) throw new Error(`用户属性不存在或尚未上报：${propertyName}`)
  if (property.typeConflict) throw new Error(`属性存在类型冲突，暂不能分析：${propertyName}`)
  return property
}

function validateGroupingConfig(grouping: {
  numericMode?: PortraitNumericMode
  numericBuckets?: IUserPropertyNumericBucket[]
  dateGranularity?: UserPropertyDateGranularity
} | undefined, propertyType: MetaPropertyType): void {
  const mode = grouping?.numericMode
  if (mode !== undefined && !NUMERIC_MODES.includes(mode)) {
    throw new Error(`不支持的数值分组方式：${String(mode)}`)
  }
  if (mode === 'CUSTOM') {
    if (!isNumericType(propertyType)) throw new Error('只有数值属性支持自定义数值区间')
    validateNumericBuckets(grouping?.numericBuckets as IUserPropertyNumericBucket[])
  }

  const granularity = grouping?.dateGranularity
  if (granularity !== undefined) {
    if (!DATE_GRANULARITIES.includes(granularity)) {
      throw new Error(`不支持的日期粒度：${String(granularity)}`)
    }
    if (granularity !== 'NONE' && propertyType !== MetaPropertyType.DATE) {
      throw new Error('只有日期属性支持日期粒度分组')
    }
  }
}

function validatePortraitSource(source: any): void {
  if (!isPlainObject(source)) throw new Error('人群来源不能为空且必须是对象')
  if (source.type === 'RULE') {
    validateAudienceRule(source.rule)
    return
  }
  if (source.type === 'SEGMENT') {
    assertNonEmptyId(source.segmentId, '分群人群必须指定非空的 segmentId')
    return
  }
  throw new Error(`人群来源类型只支持 RULE 或 SEGMENT：${String(source.type ?? '')}`)
}

function validateEventFiltersShape(
  filters: unknown,
  eventMeta: Map<string, IEventPropertyMeta>,
): void {
  if (filters === undefined) return
  if (!Array.isArray(filters) || filters.length > MAX_BEHAVIOR_FILTERS) {
    throw new Error(`事件筛选条件必须是长度不超过 ${MAX_BEHAVIOR_FILTERS} 的数组`)
  }
  filters.forEach(filter => {
    if (!isPlainObject(filter) || typeof filter.propertyName !== 'string' || !filter.propertyName) {
      throw new Error('事件筛选条件对象不合法')
    }
    if (!eventMeta.has(filter.propertyName)) {
      throw new Error(`事件属性不存在或未启用：${filter.propertyName}`)
    }
    if (typeof filter.compareType !== 'string' || !filter.compareType) {
      throw new Error('事件筛选条件 compareType 必须是非空字符串')
    }
  })
}

export function validatePortraitQueryInput(
  req: IPortraitQueryReq,
  userMeta: Map<string, IUserPropertyListItem>,
  eventMeta: Map<string, IEventPropertyMeta>,
  now?: Date,
): void {
  if (!isPlainObject(req)) throw new Error('画像查询请求必须是对象')
  if (!userMeta || !eventMeta) throw new Error('属性元数据不能为空')

  validatePortraitSource(req.target)
  const comparisons = req.comparisons === undefined ? [] : req.comparisons
  if (!Array.isArray(comparisons)) throw new Error('comparisons 必须是数组')
  if (comparisons.length > MAX_PORTRAIT_COMPARISONS) {
    throw new Error(`最多支持 ${MAX_PORTRAIT_COMPARISONS} 个对比人群`)
  }
  comparisons.forEach(source => validatePortraitSource(source))

  if (req.sampleRate !== undefined) {
    if (typeof req.sampleRate !== 'number' || !Number.isFinite(req.sampleRate) || req.sampleRate <= 0 || req.sampleRate > 1) {
      throw new Error('抽样比例 sampleRate 必须是 (0, 1] 之间的有限数字')
    }
  }
  assertValidProfileAsOf(req.profileAsOf, 'profileAsOf')

  if (!Array.isArray(req.dimensions) || req.dimensions.length === 0) {
    throw new Error('请至少添加 1 个画像信息')
  }

  const kindCounts: Record<string, number> = { PROPERTY: 0, CROSS: 0, BEHAVIOR: 0 }
  const seenIds = new Set<string>()
  const seenPropertyNames = new Set<string>()
  const maxEndDate = getYesterdayDateStr(now)

  for (const dimension of req.dimensions) {
    if (!isPlainObject(dimension)) throw new Error('画像维度配置必须是对象')
    if (!Object.prototype.hasOwnProperty.call(kindCounts, dimension.kind)) {
      throw new Error(`不支持的画像维度类型：${String(dimension.kind ?? '')}`)
    }
    kindCounts[dimension.kind] += 1
    assertNonEmptyId(dimension.id, '画像维度 id 必须是非空字符串')
    if (seenIds.has(dimension.id)) throw new Error(`画像维度 id 不能重复：${dimension.id}`)
    seenIds.add(dimension.id)
    assertValidProfileAsOf(dimension.profileAsOf, `维度 ${dimension.id} 的 profileAsOf`)

    if (dimension.kind === 'PROPERTY') {
      if (dimension.propertyName === 'user_id') {
        throw new Error('user_id 为高基数内置字段，不支持作为画像维度')
      }
      const property = resolveUserMetaProperty(userMeta, dimension.propertyName)
      if (seenPropertyNames.has(property.propertyName)) {
        throw new Error(`标签/属性维度的属性不能重复：${property.propertyName}`)
      }
      seenPropertyNames.add(property.propertyName)
      validateGroupingConfig(dimension, property.propertyType)
      continue
    }

    if (dimension.kind === 'CROSS') {
      const row = dimension.rowProperty
      const col = dimension.columnProperty
      if (!isPlainObject(row) || !isPlainObject(col)) throw new Error('交叉分布必须配置行属性和列属性')
      for (const item of [row, col]) {
        if (item.propertyName === 'user_id') {
          throw new Error('user_id 为高基数内置字段，不支持作为画像维度')
        }
      }
      const rowMeta = resolveUserMetaProperty(userMeta, row.propertyName)
      const colMeta = resolveUserMetaProperty(userMeta, col.propertyName)
      if (rowMeta.propertyName === colMeta.propertyName) {
        throw new Error('交叉分布的两个属性不能相同')
      }
      if (dimension.crossAxisTopN !== undefined) {
        if (
          typeof dimension.crossAxisTopN !== 'number'
          || !Number.isInteger(dimension.crossAxisTopN)
          || dimension.crossAxisTopN < 1
          || dimension.crossAxisTopN > MAX_PORTRAIT_CROSS_AXIS_LIMIT
        ) {
          throw new Error(`crossAxisTopN 必须是 1 到 ${MAX_PORTRAIT_CROSS_AXIS_LIMIT} 之间的整数`)
        }
      }
      validateGroupingConfig(row, rowMeta.propertyType)
      validateGroupingConfig(col, colMeta.propertyType)
      continue
    }

    if (
      typeof dimension.eventName !== 'string'
      || !dimension.eventName.trim()
      || dimension.eventName.trim().length > MAX_EVENT_NAME_LENGTH
    ) {
      throw new Error(`行为事件名 eventName 必须是长度不超过 ${MAX_EVENT_NAME_LENGTH} 的非空字符串`)
    }
    validateDateRange(dimension.timeRange, maxEndDate)
    validateEventFiltersShape(dimension.filters, eventMeta)

    if (dimension.behaviorMode === 'BEHAVIOR_METRIC') {
      if (dimension.metric !== 'COUNT' && dimension.metric !== 'SUM') {
        throw new Error('行为指标 metric 只能是 COUNT 或 SUM')
      }
      if (dimension.metric === 'SUM') {
        const metricMeta = eventMeta.get(dimension.metricPropertyName || '')
        if (!metricMeta || !isNumericType(metricMeta.propertyType)) {
          throw new Error('SUM 聚合只支持数值类型事件属性')
        }
      }
      validateGroupingConfig({ numericMode: dimension.numericMode, numericBuckets: dimension.numericBuckets }, MetaPropertyType.FLOAT)
      continue
    }

    if (dimension.behaviorMode === 'EVENT_PROPERTY') {
      if (!eventMeta.has(dimension.propertyName)) {
        throw new Error(`事件属性不存在或未启用：${dimension.propertyName || '(空属性名)'}`)
      }
      if (!['FIRST', 'LAST', 'REACH'].includes(dimension.valueMode)) {
        throw new Error(`不支持的 valueMode 取值方式：${String(dimension.valueMode ?? '')}`)
      }
      continue
    }

    throw new Error(`不支持的 behaviorMode：${String((dimension as Record<string, any>).behaviorMode ?? '')}`)
  }

  if (kindCounts.PROPERTY > MAX_PORTRAIT_PROPERTY_DIMENSIONS) {
    throw new Error('标签/属性分布最多配置 12 个条件')
  }
  if (kindCounts.CROSS > MAX_PORTRAIT_CROSS_DIMENSIONS) {
    throw new Error('属性交叉分布最多配置 1 个条件')
  }
  if (kindCounts.BEHAVIOR > MAX_PORTRAIT_BEHAVIOR_DIMENSIONS) {
    throw new Error('用户行为分布最多配置 6 个条件')
  }

  if (req.enableTgi === true && req.tgiBaseline !== undefined) {
    const baseline = req.tgiBaseline as any
    if (!isPlainObject(baseline) || !['ALL', 'RULE', 'SEGMENT'].includes(baseline.type)) {
      throw new Error('TGI 基准人群 tgiBaseline.type 必须是 ALL、RULE 或 SEGMENT')
    }
    if (baseline.type === 'RULE') validateAudienceRule(baseline.rule)
    if (baseline.type === 'SEGMENT') assertNonEmptyId(baseline.segmentId, 'TGI 基准分群必须指定非空的 segmentId')
  }
}

function resolveMaxEndDate(maxEndDate?: string, now?: Date): string {
  if (maxEndDate !== undefined) {
    if (!isValidDateOnly(maxEndDate)) throw new Error('maxEndDate 必须是合法的 YYYY-MM-DD 日期')
    return maxEndDate
  }
  return getYesterdayDateStr(now)
}

function buildDimensionEventWhere(
  fields: { eventName: string; timeRange: [string, string]; filters?: IAttributionAnalysisFilter[] },
  session: ISqlSession,
  eventMeta: Map<string, IEventPropertyMeta>,
  maxEndDate: string,
): string {
  if (typeof fields.eventName !== 'string' || !fields.eventName.trim() || fields.eventName.trim().length > MAX_EVENT_NAME_LENGTH) {
    throw new Error('行为事件名不能为空且长度不能超过 255')
  }
  validateDateRange(fields.timeRange, maxEndDate)
  const parts = [
    '`$uid` NOT IN (0, 18446744073709551615)',
    `\`$event_name\` = ${bindParam(session, 'event_name', fields.eventName.trim(), 'String')}`,
    buildServiceTimeCondition(session, fields.timeRange),
  ]
  if (fields.filters && fields.filters.length > 0) {
    if (!Array.isArray(fields.filters) || fields.filters.length > MAX_BEHAVIOR_FILTERS) {
      throw new Error('事件筛选条件数量超限')
    }
    for (const filter of fields.filters) {
      const meta = isPlainObject(filter) ? eventMeta.get(filter.propertyName) : undefined
      if (!meta) {
        throw new Error(`事件属性不存在或未启用：${isPlainObject(filter) ? filter.propertyName : ''}`)
      }
      parts.push(buildEventFilterSql(filter, meta, session))
    }
  }
  return parts.join(' AND ')
}

type IBehaviorMetricFields = {
  eventName: string
  timeRange: [string, string]
  filters?: IAttributionAnalysisFilter[]
  metric: 'COUNT' | 'SUM'
  metricPropertyName?: string
}

function buildBehaviorMetricEventAggSubquery(
  fields: IBehaviorMetricFields,
  session: ISqlSession,
  eventMeta: Map<string, IEventPropertyMeta>,
  maxEndDate: string,
): string {
  const whereSql = buildDimensionEventWhere(fields, session, eventMeta, maxEndDate)
  let metricExpr = ''
  if (fields.metric === 'COUNT') {
    metricExpr = 'count()'
  } else if (fields.metric === 'SUM') {
    const metricName = fields.metricPropertyName || ''
    const metricMeta = eventMeta.get(metricName)
    if (!metricMeta || !isNumericType(metricMeta.propertyType)) {
      throw new Error('SUM 聚合只支持数值类型事件属性')
    }
    if (!EVENT_COLUMN_NAME_RE.test(metricName)) {
      throw new Error(`事件属性名不合法：${metricName}`)
    }
    metricExpr = `sum(toFloat64OrZero(toString(\`${metricName}\`)))`
  } else {
    throw new Error('行为指标只支持 COUNT 或 SUM')
  }
  const eventKeyExpr = "concat(`$web_site`, '|', toString(`$uid`))"
  return `SELECT ${eventKeyExpr} AS event_match_key, ${metricExpr} AS metric_value FROM \`probe_x\`.\`final_event_log\` WHERE ${whereSql} GROUP BY ${eventKeyExpr}`
}

interface IQuantileSlot {
  alias: 'q0' | 'q1'
  property?: IUserPropertyListItem
}

function errorSqlResult(err: unknown): ISqlGenerateResult {
  return { sql: '', params: {}, error: err instanceof Error ? err.message : String(err) }
}

export function generateDimensionQuantilePrequerySql(
  dimension: PortraitDimensionConfig,
  targetUserSetSql: string,
  opts: {
    appId?: string
    defaultProfileAsOf?: string
    userMeta: Map<string, IUserPropertyListItem>
    eventMeta: Map<string, IEventPropertyMeta>
    session: ISqlSession
    maxEndDate?: string
    now?: Date
  },
): ISqlGenerateResult | null {
  try {
    if (!dimension || typeof dimension !== 'object') throw new Error('维度配置不能为空')
    if (!opts || !opts.session) throw new Error('SQL 会话不能为空')

    const slots: IQuantileSlot[] = []
    if (dimension.kind === 'PROPERTY') {
      if (dimension.propertyName === 'user_id') throw new Error('user_id 不支持作为画像维度')
      const property = resolveUserMetaProperty(opts.userMeta, dimension.propertyName)
      if (isNumericType(property.propertyType) && (dimension.numericMode || 'DEFAULT') === 'DEFAULT') {
        slots.push({ alias: 'q0', property })
      }
    } else if (dimension.kind === 'CROSS') {
      const rowMeta = resolveUserMetaProperty(opts.userMeta, dimension.rowProperty?.propertyName)
      const colMeta = resolveUserMetaProperty(opts.userMeta, dimension.columnProperty?.propertyName)
      if (isNumericType(rowMeta.propertyType) && (dimension.rowProperty.numericMode || 'DEFAULT') === 'DEFAULT') {
        slots.push({ alias: 'q0', property: rowMeta })
      }
      if (isNumericType(colMeta.propertyType) && (dimension.columnProperty.numericMode || 'DEFAULT') === 'DEFAULT') {
        slots.push({ alias: 'q1', property: colMeta })
      }
    } else if (dimension.kind === 'BEHAVIOR' && dimension.behaviorMode === 'BEHAVIOR_METRIC') {
      if (dimension.numericMode === undefined || dimension.numericMode === 'DEFAULT') {
        slots.push({ alias: 'q0' })
      }
    }

    if (slots.length === 0) return null
    if (typeof targetUserSetSql !== 'string' || !targetUserSetSql.trim()) {
      throw new Error('目标人群 userSetSql 不能为空')
    }
    const session = opts.session

    let sql = ''
    if (dimension.kind === 'PROPERTY' || dimension.kind === 'CROSS') {
      const latestSql = buildLatestUsersSubquery({
        profileAsOf: dimension.profileAsOf || opts.defaultProfileAsOf,
      }, session)
      const selects = slots.map(slot => `${profilePropertyExpr('lu.profile_json', slot.property as IUserPropertyListItem, session).value} AS ${slot.alias}`)
      const preparedSub = `SELECT ${selects.join(', ')} FROM (${targetUserSetSql}) AS cu LEFT JOIN (${latestSql}) AS lu ON cu.app_id = lu.app_id AND cu.user_id = lu.user_id`
      const quantileSelects = slots.map(slot => `quantiles(0.2, 0.4, 0.6, 0.8)(pr.${slot.alias}) AS ${slot.alias}`)
      sql = `SELECT ${quantileSelects.join(', ')} FROM (${preparedSub}) AS pr`
    } else {
      const behaviorDim = dimension as Extract<PortraitDimensionConfig, { kind: 'BEHAVIOR' }>
      if (behaviorDim.behaviorMode !== 'BEHAVIOR_METRIC') throw new Error('该行为维度不支持指标分位数预查询')
      if (behaviorDim.metric !== 'COUNT' && behaviorDim.metric !== 'SUM') throw new Error('行为指标只支持 COUNT 或 SUM')
      const maxEndDate = resolveMaxEndDate(opts.maxEndDate, opts.now)
      const metricSub = buildBehaviorMetricEventAggSubquery(behaviorDim, session, opts.eventMeta, maxEndDate)
      const perUserSub = `SELECT cu.user_key AS user_key, coalesce(bm.metric_value, 0) AS metric_value FROM (${targetUserSetSql}) AS cu LEFT JOIN (${metricSub}) AS bm ON cu.event_match_key = bm.event_match_key GROUP BY cu.user_key, coalesce(bm.metric_value, 0)`
      if (behaviorDim.metric === 'COUNT') {
        sql = `SELECT quantilesIf(0.2, 0.4, 0.6, 0.8)(pr.metric_value, pr.metric_value > 0) AS q0 FROM (${perUserSub}) AS pr`
      } else {
        sql = `SELECT quantiles(0.2, 0.4, 0.6, 0.8)(pr.metric_value) AS q0 FROM (${perUserSub}) AS pr`
      }
    }

    return { sql, params: pickUsedParams(sql, session.params) }
  } catch (err) {
    return errorSqlResult(err)
  }
}

function buildCrossAxisTopSubquery(
  axis: 'row' | 'column',
  topN: number,
  preparedBucketsSub: string,
): string {
  const inner = `SELECT bucket_key, bucket_label FROM (${preparedBucketsSub}) WHERE bucket_key NOT IN ('__unknown__', '__other__')`
  return `SELECT '${axis}' AS axis, bucket_key, bucket_label, count() AS cnt FROM (${inner}) GROUP BY bucket_key, bucket_label ORDER BY cnt DESC, bucket_key ASC LIMIT ${topN}`
}

export function generateDimensionCrossTopPrequerySql(
  dimension: IPortraitCrossDimension,
  targetUserSetSql: string,
  opts: {
    appId?: string
    defaultProfileAsOf?: string
    userMeta: Map<string, IUserPropertyListItem>
    session: ISqlSession
    resolvedNumericBuckets?: Record<string, IUserPropertyNumericBucket[]>
  },
): ISqlGenerateResult {
  try {
    if (!dimension || (dimension as any).kind !== 'CROSS') {
      throw new Error('只有 CROSS 交叉维度支持交叉 Top 预查询')
    }
    if (!opts || !opts.session || !opts.userMeta) throw new Error('预查询上下文不完整')
    if (typeof targetUserSetSql !== 'string' || !targetUserSetSql.trim()) {
      throw new Error('目标人群 userSetSql 不能为空')
    }
    const session = opts.session
    const topN = dimension.crossAxisTopN || MAX_PORTRAIT_CROSS_AXIS_BUCKETS
    if (!Number.isInteger(topN) || topN < 1 || topN > MAX_PORTRAIT_CROSS_AXIS_LIMIT) {
      throw new Error(`crossAxisTopN 必须是 1 到 ${MAX_PORTRAIT_CROSS_AXIS_LIMIT} 之间的整数`)
    }

    const rowMeta = resolveUserMetaProperty(opts.userMeta, dimension.rowProperty?.propertyName)
    const colMeta = resolveUserMetaProperty(opts.userMeta, dimension.columnProperty?.propertyName)
    if (rowMeta.propertyName === 'user_id' || colMeta.propertyName === 'user_id') {
      throw new Error('user_id 不支持作为交叉维度属性')
    }
    if (rowMeta.propertyName === colMeta.propertyName) throw new Error('交叉分布的两个属性不能相同')
    validateGroupingConfig(dimension.rowProperty, rowMeta.propertyType)
    validateGroupingConfig(dimension.columnProperty, colMeta.propertyType)

    const resolvedRow = opts.resolvedNumericBuckets?.[`${dimension.id}:row`]
    const resolvedCol = opts.resolvedNumericBuckets?.[`${dimension.id}:column`]
    if (
      isNumericType(rowMeta.propertyType)
      && (dimension.rowProperty.numericMode || 'DEFAULT') === 'DEFAULT'
      && (!Array.isArray(resolvedRow) || !resolvedRow.length)
    ) {
      throw new Error('交叉数值默认区间尚未完成分桶计算')
    }
    if (
      isNumericType(colMeta.propertyType)
      && (dimension.columnProperty.numericMode || 'DEFAULT') === 'DEFAULT'
      && (!Array.isArray(resolvedCol) || !resolvedCol.length)
    ) {
      throw new Error('交叉数值默认区间尚未完成分桶计算')
    }

    const latestSql = buildLatestUsersSubquery({
      profileAsOf: dimension.profileAsOf || opts.defaultProfileAsOf,
    }, session)

    const buildPrepared = (property: IUserPropertyListItem, grouping: IPortraitValueGrouping, resolved?: IUserPropertyNumericBucket[]): string => {
      const valueExpr = profilePropertyExpr('lu.profile_json', property, session)
      const bucketExprs = buildPropertyGroupingExprs(valueExpr.value, valueExpr.stringValue, property.propertyType, grouping, session, resolved)
      return `SELECT ${bucketExprs.keyExpr} AS bucket_key, ${bucketExprs.labelExpr} AS bucket_label FROM (${targetUserSetSql}) AS cu LEFT JOIN (${latestSql}) AS lu ON cu.app_id = lu.app_id AND cu.user_id = lu.user_id`
    }

    const rowPrepared = buildPrepared(rowMeta, {
      numericMode: dimension.rowProperty.numericMode || 'DEFAULT',
      numericBuckets: dimension.rowProperty.numericBuckets,
      dateGranularity: dimension.rowProperty.dateGranularity,
    }, resolvedRow)
    const colPrepared = buildPrepared(colMeta, {
      numericMode: dimension.columnProperty.numericMode || 'DEFAULT',
      numericBuckets: dimension.columnProperty.numericBuckets,
      dateGranularity: dimension.columnProperty.dateGranularity,
    }, resolvedCol)

    const rowTop = buildCrossAxisTopSubquery('row', topN, rowPrepared)
    const colTop = buildCrossAxisTopSubquery('column', topN, colPrepared)
    const sql = `SELECT axis, bucket_key, bucket_label, cnt FROM (${rowTop}) UNION ALL SELECT axis, bucket_key, bucket_label, cnt FROM (${colTop})`
    return { sql, params: pickUsedParams(sql, session.params) }
  } catch (err) {
    return errorSqlResult(err)
  }
}

function buildCrowdUsersSubquery(ctx: IDimensionBuildContext): string {
  if (!Array.isArray(ctx.sources) || ctx.sources.length === 0) {
    throw new Error('画像 SQL 至少需要一个目标人群来源')
  }
  const sources: ICrowdSqlSource[] = [...ctx.sources]
  if (ctx.baselineSource) {
    if (ctx.baselineSource.crowdId !== PORTRAIT_BASELINE_CROWD_ID) {
      throw new Error(`TGI 基准人群的 crowdId 必须为 ${PORTRAIT_BASELINE_CROWD_ID}`)
    }
    sources.push(ctx.baselineSource)
  }

  const branches = sources.map(source => {
    assertNonEmptyId(source?.crowdId, '人群 crowdId 必须是非空字符串')
    if (typeof source.userSetSql !== 'string' || !source.userSetSql.trim()) {
      throw new Error(`人群 ${source.crowdId} 的 userSetSql 不能为空`)
    }
    const crowdParam = bindParam(ctx.session, 'crowd_id', source.crowdId, 'String')
    return `SELECT ${crowdParam} AS crowd_id, s.user_key, s.event_match_key, s.app_id, s.user_id, s.web_site FROM (${source.userSetSql}) AS s`
  })

  return `SELECT DISTINCT crowd_id, user_key, event_match_key, app_id, user_id, web_site FROM (${branches.join(' UNION ALL ')})`
}

function buildPropertyDistributionSql(
  dimension: Extract<PortraitDimensionConfig, { kind: 'PROPERTY' }>,
  ctx: IDimensionBuildContext,
  crowdUsersSql: string,
): string {
  if (dimension.propertyName === 'user_id') throw new Error('user_id 不支持作为画像维度')
  const property = resolveUserMetaProperty(ctx.userMeta, dimension.propertyName)
  validateGroupingConfig(dimension, property.propertyType)
  const resolvedBuckets = ctx.resolvedNumericBuckets?.[dimension.id]

  const latestSql = buildLatestUsersSubquery({
    profileAsOf: dimension.profileAsOf || ctx.defaultProfileAsOf,
  }, ctx.session)
  const pExpr = profilePropertyExpr('lu.profile_json', property, ctx.session)
  const exprs = buildPropertyGroupingExprs(
    pExpr.value,
    pExpr.stringValue,
    property.propertyType,
    {
      numericMode: dimension.numericMode || 'DEFAULT',
      numericBuckets: dimension.numericBuckets,
      dateGranularity: dimension.dateGranularity,
    },
    ctx.session,
    resolvedBuckets,
  )
  const inner = `SELECT cu.crowd_id AS crowd_id, ${exprs.keyExpr} AS bucket_key, ${exprs.labelExpr} AS bucket_label FROM (${crowdUsersSql}) AS cu LEFT JOIN (${latestSql}) AS lu ON cu.app_id = lu.app_id AND cu.user_id = lu.user_id`
  return `SELECT crowd_id, bucket_key, bucket_label, count() AS cnt FROM (${inner}) GROUP BY crowd_id, bucket_key, bucket_label`
}

function buildBehaviorMetricDistributionSql(
  dimension: Extract<PortraitDimensionConfig, { behaviorMode: 'BEHAVIOR_METRIC' }>,
  ctx: IDimensionBuildContext,
  crowdUsersSql: string,
): string {
  const maxEndDate = resolveMaxEndDate(ctx.maxEndDate, ctx.now)
  if (dimension.numericMode !== undefined && !NUMERIC_MODES.includes(dimension.numericMode)) {
    throw new Error(`不支持的数值分组方式：${String(dimension.numericMode)}`)
  }
  const mode = dimension.numericMode || 'DEFAULT'
  if (mode === 'CUSTOM') {
    validateNumericBuckets(dimension.numericBuckets as IUserPropertyNumericBucket[])
  }
  const metricSub = buildBehaviorMetricEventAggSubquery(dimension, ctx.session, ctx.eventMeta, maxEndDate)
  const valueExpr = 'coalesce(bm.metric_value, 0)'
  const propertyType = dimension.metric === 'COUNT' ? MetaPropertyType.NUMBER : MetaPropertyType.FLOAT
  const resolvedBuckets = ctx.resolvedNumericBuckets?.[dimension.id]
  if (mode === 'DEFAULT' && (!Array.isArray(resolvedBuckets) || !resolvedBuckets.length)) {
    throw new Error('数值默认区间尚未完成分桶计算')
  }
  const exprs = buildPropertyGroupingExprs(
    valueExpr,
    `toString(${valueExpr})`,
    propertyType,
    { numericMode: mode, numericBuckets: dimension.numericBuckets },
    ctx.session,
    resolvedBuckets,
  )
  const inner = `SELECT cu.crowd_id AS crowd_id, ${exprs.keyExpr} AS bucket_key, ${exprs.labelExpr} AS bucket_label FROM (${crowdUsersSql}) AS cu LEFT JOIN (${metricSub}) AS bm ON cu.event_match_key = bm.event_match_key`
  return `SELECT crowd_id, bucket_key, bucket_label, count() AS cnt FROM (${inner}) GROUP BY crowd_id, bucket_key, bucket_label`
}

function buildEventPropertyDistributionSql(
  dimension: Extract<PortraitDimensionConfig, { behaviorMode: 'EVENT_PROPERTY' }>,
  ctx: IDimensionBuildContext,
  crowdUsersSql: string,
): string {
  const maxEndDate = resolveMaxEndDate(ctx.maxEndDate, ctx.now)
  if (!['FIRST', 'LAST', 'REACH'].includes(dimension.valueMode)) {
    throw new Error(`不支持的 valueMode 取值方式：${String(dimension.valueMode)}`)
  }
  const propertyMeta = ctx.eventMeta.get(dimension.propertyName)
  if (!propertyMeta) throw new Error(`事件属性不存在或未启用：${dimension.propertyName || '(空属性名)'}`)
  const { col } = eventColumnPropertyExpr(propertyMeta, ctx.session)
  const whereSql = buildDimensionEventWhere(dimension, ctx.session, ctx.eventMeta, maxEndDate)
  const eventKeyExpr = "concat(`$web_site`, '|', toString(`$uid`))"

  const eventKeySelect = `${eventKeyExpr} AS event_match_key`
  let evSub: string
  if (dimension.valueMode === 'REACH') {
    evSub = `SELECT ${eventKeySelect}, ${col} AS prop_value FROM \`probe_x\`.\`final_event_log\` WHERE ${whereSql}`
  } else {
    const valueAggExpr = dimension.valueMode === 'FIRST'
      ? `argMin(${col}, tuple(\`$service_time\`, \`$event_id\`))`
      : `argMax(${col}, tuple(\`$service_time\`, \`$event_id\`))`
    evSub = `SELECT ${eventKeySelect}, ${valueAggExpr} AS prop_value FROM \`probe_x\`.\`final_event_log\` WHERE ${whereSql} GROUP BY ${eventKeyExpr}`
  }
  const exprs: IBucketSqlExprs = buildPropertyGroupingExprs(
    'ev.prop_value',
    'toString(ev.prop_value)',
    propertyMeta.propertyType,
    { numericMode: 'DISCRETE' },
    ctx.session,
  )
  const inner = `SELECT cu.crowd_id AS crowd_id, cu.user_key AS user_key, ${exprs.keyExpr} AS bucket_key, ${exprs.labelExpr} AS bucket_label FROM (${crowdUsersSql}) AS cu INNER JOIN (${evSub}) AS ev ON cu.event_match_key = ev.event_match_key`

  if (dimension.valueMode === 'REACH') {
    const distinctSub = `SELECT DISTINCT crowd_id, bucket_key, bucket_label, user_key FROM (${inner})`
    return `SELECT crowd_id, bucket_key, bucket_label, count() AS cnt FROM (${distinctSub}) GROUP BY crowd_id, bucket_key, bucket_label`
  }

  const groupedSub = `SELECT crowd_id, bucket_key, bucket_label, count() AS cnt FROM (${inner}) GROUP BY crowd_id, bucket_key, bucket_label`
  return `SELECT crowd_id, bucket_key, bucket_label, cnt, sum(cnt) OVER (PARTITION BY crowd_id) AS crowd_triggered FROM (${groupedSub})`
}

function buildTopKeyCondition(keys: string[], keyColumn: string, paramPrefix: string, session: ISqlSession): string {
  const cleaned = Array.from(new Set(
    (Array.isArray(keys) ? keys : []).filter(k => typeof k === 'string' && k !== '__unknown__' && k !== '__other__'),
  ))
  if (cleaned.length === 0) return '0 = 1'
  const params = cleaned.map(k => bindParam(session, paramPrefix, k, 'String'))
  return `${keyColumn} IN (${params.join(', ')})`
}

function buildCrossDistributionSql(
  dimension: IPortraitCrossDimension,
  ctx: IDimensionBuildContext,
  crowdUsersSql: string,
): string {
  const axes = ctx.resolvedCrossAxes?.[dimension.id]
  if (!axes || !Array.isArray(axes.rowKeys) || !Array.isArray(axes.columnKeys)) {
    throw new Error('交叉分布 Top 轴取值尚未计算')
  }
  if (dimension.rowProperty?.propertyName === 'user_id' || dimension.columnProperty?.propertyName === 'user_id') {
    throw new Error('user_id 不支持作为交叉维度属性')
  }
  const rowMeta = resolveUserMetaProperty(ctx.userMeta, dimension.rowProperty?.propertyName)
  const colMeta = resolveUserMetaProperty(ctx.userMeta, dimension.columnProperty?.propertyName)
  if (rowMeta.propertyName === colMeta.propertyName) throw new Error('交叉分布的两个属性不能相同')
  validateGroupingConfig(dimension.rowProperty, rowMeta.propertyType)
  validateGroupingConfig(dimension.columnProperty, colMeta.propertyType)

  const rowResolved = ctx.resolvedNumericBuckets?.[`${dimension.id}:row`]
  const colResolved = ctx.resolvedNumericBuckets?.[`${dimension.id}:column`]
  if (isNumericType(rowMeta.propertyType) && (dimension.rowProperty.numericMode || 'DEFAULT') === 'DEFAULT' && (!rowResolved || !rowResolved.length)) {
    throw new Error('交叉数值默认区间尚未完成分桶计算')
  }
  if (isNumericType(colMeta.propertyType) && (dimension.columnProperty.numericMode || 'DEFAULT') === 'DEFAULT' && (!colResolved || !colResolved.length)) {
    throw new Error('交叉数值默认区间尚未完成分桶计算')
  }

  const latestSql = buildLatestUsersSubquery({
    profileAsOf: dimension.profileAsOf || ctx.defaultProfileAsOf,
  }, ctx.session)

  const rowPExpr = profilePropertyExpr('lu.profile_json', rowMeta, ctx.session)
  const colPExpr = profilePropertyExpr('lu.profile_json', colMeta, ctx.session)
  const rowGrouping = buildPropertyGroupingExprs(
    rowPExpr.value,
    rowPExpr.stringValue,
    rowMeta.propertyType,
    {
      numericMode: dimension.rowProperty.numericMode || 'DEFAULT',
      numericBuckets: dimension.rowProperty.numericBuckets,
      dateGranularity: dimension.rowProperty.dateGranularity,
    },
    ctx.session,
    rowResolved,
  )
  const colGrouping = buildPropertyGroupingExprs(
    colPExpr.value,
    colPExpr.stringValue,
    colMeta.propertyType,
    {
      numericMode: dimension.columnProperty.numericMode || 'DEFAULT',
      numericBuckets: dimension.columnProperty.numericBuckets,
      dateGranularity: dimension.columnProperty.dateGranularity,
    },
    ctx.session,
    colResolved,
  )

  const layer1 = `SELECT cu.crowd_id AS crowd_id, ${rowGrouping.keyExpr} AS raw_row_key, ${rowGrouping.labelExpr} AS raw_row_label, ${colGrouping.keyExpr} AS raw_col_key, ${colGrouping.labelExpr} AS raw_col_label FROM (${crowdUsersSql}) AS cu LEFT JOIN (${latestSql}) AS lu ON cu.app_id = lu.app_id AND cu.user_id = lu.user_id`
  const rowInCond = buildTopKeyCondition(axes.rowKeys, 'raw_row_key', 'toprk', ctx.session)
  const colInCond = buildTopKeyCondition(axes.columnKeys, 'raw_col_key', 'topck', ctx.session)
  const layer2 = `SELECT crowd_id, multiIf(raw_row_key = '__unknown__', '__unknown__', ${rowInCond}, raw_row_key, '__other__') AS row_key, raw_row_label, multiIf(raw_col_key = '__unknown__', '__unknown__', ${colInCond}, raw_col_key, '__other__') AS col_key, raw_col_label FROM (${layer1})`
  const otherLabelParam = bindParam(ctx.session, 'cross_other_label', '其他', 'String')
  const layer3 = `SELECT crowd_id, row_key, if(row_key = '__other__', ${otherLabelParam}, raw_row_label) AS row_label, col_key, if(col_key = '__other__', ${otherLabelParam}, raw_col_label) AS col_label FROM (${layer2})`
  return `SELECT crowd_id, row_key, row_label, col_key, col_label, count() AS cnt FROM (${layer3}) GROUP BY crowd_id, row_key, row_label, col_key, col_label`
}

export function generateDimensionDistributionSql(
  dimension: PortraitDimensionConfig,
  ctx: IDimensionBuildContext,
): ISqlGenerateResult {
  try {
    if (!dimension || typeof dimension !== 'object') throw new Error('画像维度配置不能为空')
    if (!ctx || !ctx.session) throw new Error('维度 SQL 上下文 session 不能为空')
    assertValidProfileAsOf(dimension.profileAsOf, '维度 profileAsOf')
    const session = ctx.session
    const crowdUsersSql = buildCrowdUsersSubquery(ctx)

    let sql = ''
    if (dimension.kind === 'PROPERTY') {
      sql = buildPropertyDistributionSql(dimension, ctx, crowdUsersSql)
    } else if (dimension.kind === 'CROSS') {
      sql = buildCrossDistributionSql(dimension, ctx, crowdUsersSql)
    } else if (dimension.kind === 'BEHAVIOR') {
      if (dimension.behaviorMode === 'BEHAVIOR_METRIC') {
        sql = buildBehaviorMetricDistributionSql(dimension, ctx, crowdUsersSql)
      } else if (dimension.behaviorMode === 'EVENT_PROPERTY') {
        sql = buildEventPropertyDistributionSql(dimension, ctx, crowdUsersSql)
      } else {
        throw new Error(`不支持的 behaviorMode：${String((dimension as any).behaviorMode)}`)
      }
    } else {
      throw new Error(`不支持的画像维度类型：${String((dimension as any).kind)}`)
    }

    return { sql, params: pickUsedParams(sql, session.params) }
  } catch (err) {
    return errorSqlResult(err)
  }
}
