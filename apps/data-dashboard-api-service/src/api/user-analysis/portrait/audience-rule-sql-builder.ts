import {
  AggregatorCompareType,
  BehaviorAggregator,
  CompareText,
  ConditionLogic,
  MetaPropertyType,
  SegmentConditionType,
} from '../../../../../../libs/shared-types/src'
import type {
  IAttributionAnalysisFilter,
  IPortraitAudienceRule,
  IPortraitBehaviorCondition,
  IPortraitPropertyCondition,
  IUserPropertyListItem,
} from '../../../../../../libs/shared-types/src'
import type { ISqlGenerateResult } from '../../data-analysis/type'
import {
  buildBaseUsersSubquery,
  buildEventFilterSql,
  buildSampledUserSetSubquery,
  buildServiceTimeCondition,
  buildUserPropertyFilterSql,
  createSqlSession,
  getYesterdayDateStr,
  isValidDateOnly,
  bindParam,
  pickUsedParams,
  validateDateRange,
} from './portrait-sql-utils'
import type { IEventPropertyMeta, ISqlSession } from './portrait-sql-utils'

export const MAX_PORTRAIT_RULE_CONDITIONS = 100
export const MAX_PORTRAIT_RULE_GROUPS = 20

const MAX_BEHAVIOR_FILTERS = 20
const MAX_EVENT_NAME_LENGTH = 255
const EVENT_COLUMN_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/

const AGGREGATOR_COMPARE_SQL: Record<string, string> = {
  [AggregatorCompareType.GT]: '>',
  [AggregatorCompareType.GTE]: '>=',
  [AggregatorCompareType.LT]: '<',
  [AggregatorCompareType.LTE]: '<=',
  [AggregatorCompareType.EQ]: '=',
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function assertCompareType(compareType: unknown): void {
  if (typeof compareType !== 'string' || !Object.prototype.hasOwnProperty.call(CompareText, compareType)) {
    throw new Error(`不支持的筛选比较方式：${String(compareType ?? '')}`)
  }
}

export function buildEventMetaMap(list?: IEventPropertyMeta[]): Map<string, IEventPropertyMeta> {
  const result = new Map<string, IEventPropertyMeta>()
  for (const item of Array.isArray(list) ? list : []) {
    if (item && typeof item.propertyName === 'string' && item.propertyName) {
      result.set(item.propertyName, item)
    }
  }
  return result
}

export function buildUserMetaMap(list?: IUserPropertyListItem[]): Map<string, IUserPropertyListItem> {
  const result = new Map<string, IUserPropertyListItem>()
  for (const item of Array.isArray(list) ? list : []) {
    if (item && typeof item.propertyName === 'string' && item.propertyName) {
      result.set(item.propertyName, item)
    }
  }
  if (!result.has('user_id')) {
    result.set('user_id', {
      propertyName: 'user_id',
      propertyType: MetaPropertyType.STRING,
      isBuiltin: true,
    })
  }
  return result
}

function validateFilterShape(filter: any): void {
  if (!isPlainObject(filter)) throw new Error('属性筛选条件必须是对象')
  if (typeof filter.propertyName !== 'string' || !filter.propertyName.trim()) {
    throw new Error('筛选属性名必须是非空字符串')
  }
  assertCompareType(filter.compareType)
  if (filter.propertyValue === undefined) throw new Error('筛选值 propertyValue 不能为空')
}

function validateBehaviorConditionShape(condition: Record<string, any>): void {
  if (typeof condition.eventName !== 'string' || !condition.eventName.trim() || condition.eventName.trim().length > MAX_EVENT_NAME_LENGTH) {
    throw new Error('行为事件名 eventName 必须是长度不超过 255 的非空字符串')
  }
  validateDateRange(condition.timeRange)
  if (!Object.values(BehaviorAggregator).includes(condition.aggregator)) {
    throw new Error(`不支持的行为聚合方式：${String(condition.aggregator ?? '')}`)
  }

  if (condition.aggregator === BehaviorAggregator.COUNT) {
    if (!Object.values(AggregatorCompareType).includes(condition.compareType)) {
      throw new Error('COUNT 行为条件必须指定合法的比较方式 compareType')
    }
    if (typeof condition.compareValue !== 'number' || !Number.isInteger(condition.compareValue) || condition.compareValue < 0) {
      throw new Error('COUNT 行为条件的 compareValue 必须是大于等于 0 的整数')
    }
  }

  if (condition.aggregator === BehaviorAggregator.SUM) {
    if (typeof condition.metricPropertyName !== 'string' || !condition.metricPropertyName.trim()) {
      throw new Error('SUM 行为条件必须指定非空的指标属性名 metricPropertyName')
    }
    if (!Object.values(AggregatorCompareType).includes(condition.compareType)) {
      throw new Error('SUM 行为条件必须指定合法的比较方式 compareType')
    }
    if (typeof condition.compareValue !== 'number' || !Number.isFinite(condition.compareValue)) {
      throw new Error('SUM 行为条件的 compareValue 必须是有限数字')
    }
  }

  if (condition.filters !== undefined) {
    if (!Array.isArray(condition.filters) || condition.filters.length > MAX_BEHAVIOR_FILTERS) {
      throw new Error(`行为筛选条件 filters 必须是长度不超过 ${MAX_BEHAVIOR_FILTERS} 的数组`)
    }
    condition.filters.forEach(filter => validateFilterShape(filter))
  }
}

export function validateAudienceRule(rule: unknown): void {
  if (!isPlainObject(rule)) throw new Error('人群规则必须是对象')
  if (rule.appId !== undefined && (typeof rule.appId !== 'string' || !rule.appId.trim())) {
    throw new Error('规则 appId 必须是非空字符串')
  }
  if (rule.profileAsOf !== undefined && !isValidDateOnly(rule.profileAsOf)) {
    throw new Error('规则 profileAsOf 必须是合法的 YYYY-MM-DD 日期')
  }

  const groups = rule.conditionGroups
  if (!Array.isArray(groups) || groups.length === 0) {
    throw new Error('人群规则至少需要一个非空的条件组 conditionGroups')
  }
  if (groups.length > MAX_PORTRAIT_RULE_GROUPS) {
    throw new Error(`人群规则条件组最多 ${MAX_PORTRAIT_RULE_GROUPS} 组`)
  }

  let totalConditions = 0
  for (const group of groups) {
    if (!isPlainObject(group)) throw new Error('条件组必须是对象')
    if (group.logic !== ConditionLogic.AND && group.logic !== ConditionLogic.OR) {
      throw new Error(`条件组 logic 只能是 AND 或 OR：${String(group.logic ?? '')}`)
    }
    if (!Array.isArray(group.conditions) || group.conditions.length === 0) {
      throw new Error('条件组 conditions 必须是非空数组')
    }
    totalConditions += group.conditions.length
    if (totalConditions > MAX_PORTRAIT_RULE_CONDITIONS) {
      throw new Error(`人群规则条件总数不能超过 ${MAX_PORTRAIT_RULE_CONDITIONS} 个`)
    }

    for (const condition of group.conditions) {
      if (!isPlainObject(condition)) throw new Error('条件必须是对象')
      if (condition.type === SegmentConditionType.PROPERTY) {
        validateFilterShape(condition.filter)
      } else if (condition.type === SegmentConditionType.BEHAVIOR) {
        validateBehaviorConditionShape(condition)
      } else {
        throw new Error(`不支持的条件类型：${String(condition.type ?? '')}`)
      }
    }
  }
}

export interface IRuleUserSetBuildOptions {
  rule: IPortraitAudienceRule
  appId?: string
  profileAsOf?: string
  maxEndDate?: string
  now?: Date
}

function resolveEventMetaForFilter(filter: IAttributionAnalysisFilter, eventMeta: Map<string, IEventPropertyMeta>): IEventPropertyMeta {
  if (!isPlainObject(filter) || typeof filter.propertyName !== 'string') {
    throw new Error('事件筛选条件不合法')
  }
  const meta = eventMeta.get(filter.propertyName)
  if (!meta) {
    throw new Error(`事件属性不存在或未启用：${filter.propertyName || '(空属性名)'}`)
  }
  return meta
}

function buildEventWhereSql(
  cond: Pick<IPortraitBehaviorCondition, 'eventName' | 'timeRange' | 'filters'>,
  session: ISqlSession,
  eventMeta: Map<string, IEventPropertyMeta>,
  maxEndDate: string,
): string {
  validateDateRange(cond.timeRange, maxEndDate)
  const parts = [
    '`$uid` NOT IN (0, 18446744073709551615)',
    `\`$event_name\` = ${bindParam(session, 'event_name', cond.eventName.trim(), 'String')}`,
    buildServiceTimeCondition(session, cond.timeRange),
  ]
  if (cond.filters && cond.filters.length > 0) {
    for (const filter of cond.filters) {
      const meta = resolveEventMetaForFilter(filter, eventMeta)
      parts.push(buildEventFilterSql(filter, meta, session))
    }
  }
  return parts.join(' AND ')
}

function buildBehaviorConditionPredicate(
  cond: IPortraitBehaviorCondition,
  session: ISqlSession,
  eventMeta: Map<string, IEventPropertyMeta>,
  maxEndDate: string,
): string {
  const whereSql = buildEventWhereSql(cond, session, eventMeta, maxEndDate)
  const eventKeyExpr = "concat(`$web_site`, '|', toString(`$uid`))"

  if (cond.aggregator === BehaviorAggregator.DID || cond.aggregator === BehaviorAggregator.DID_NOT) {
    const sub = `SELECT DISTINCT ${eventKeyExpr} AS event_match_key FROM \`probe_x\`.\`final_event_log\` WHERE ${whereSql}`
    return cond.aggregator === BehaviorAggregator.DID
      ? `u.event_match_key IN (${sub})`
      : `u.event_match_key NOT IN (${sub})`
  }

  if (cond.aggregator === BehaviorAggregator.COUNT) {
    const k = cond.compareValue
    const countCompareSub = (opSymbol: string): string => {
      const compareParam = bindParam(session, 'count_compare', String(k), 'Int64')
      return `SELECT ${eventKeyExpr} AS event_match_key FROM \`probe_x\`.\`final_event_log\` WHERE ${whereSql} GROUP BY ${eventKeyExpr} HAVING count() ${opSymbol} ${compareParam}`
    }
    switch (cond.compareType) {
      case AggregatorCompareType.GT:
        return `u.event_match_key IN (${countCompareSub('>')})`
      case AggregatorCompareType.GTE:
        return k === 0 ? '1 = 1' : `u.event_match_key IN (${countCompareSub('>=')})`
      case AggregatorCompareType.LT:
        return k === 0 ? '0 = 1' : `u.event_match_key NOT IN (${countCompareSub('>=')})`
      case AggregatorCompareType.LTE:
        return `u.event_match_key NOT IN (${countCompareSub('>')})`
      case AggregatorCompareType.EQ:
        if (k === 0) {
          const triggeredSub = `SELECT DISTINCT ${eventKeyExpr} AS event_match_key FROM \`probe_x\`.\`final_event_log\` WHERE ${whereSql}`
          return `u.event_match_key NOT IN (${triggeredSub})`
        }
        return `u.event_match_key IN (${countCompareSub('=')})`
      default:
        throw new Error(`不支持的聚合比较方式：${String(cond.compareType ?? '')}`)
    }
  }

  const op = cond.compareType ? AGGREGATOR_COMPARE_SQL[cond.compareType] : undefined
  if (!op) throw new Error(`不支持的聚合比较方式：${String(cond.compareType ?? '')}`)

  if (cond.aggregator === BehaviorAggregator.SUM) {
    const metricName = cond.metricPropertyName || ''
    const metricMeta = eventMeta.get(metricName)
    if (
      !metricMeta
      || (metricMeta.propertyType !== MetaPropertyType.NUMBER && metricMeta.propertyType !== MetaPropertyType.FLOAT)
    ) {
      throw new Error(`SUM 聚合只支持数值类型事件属性：${metricName || '(空属性名)'}`)
    }
    if (!EVENT_COLUMN_NAME_RE.test(metricName)) {
      throw new Error(`事件属性名不合法：${metricName}`)
    }
    const aggExpr = `sum(toFloat64OrZero(toString(\`${metricName}\`)))`
    const compareParam = bindParam(session, 'sum_compare', String(cond.compareValue), 'Float64')
    const sub = `SELECT ${eventKeyExpr} AS event_match_key FROM \`probe_x\`.\`final_event_log\` WHERE ${whereSql} GROUP BY ${eventKeyExpr} HAVING ${aggExpr} ${op} ${compareParam}`
    return `u.event_match_key IN (${sub})`
  }

  throw new Error(`不支持的行为聚合方式：${String(cond.aggregator ?? '')}`)
}

export function buildRuleUserSetSubquery(
  opts: IRuleUserSetBuildOptions,
  userMeta: Map<string, IUserPropertyListItem>,
  eventMeta: Map<string, IEventPropertyMeta>,
  session: ISqlSession,
): string {
  if (!opts || !opts.rule) throw new Error('人群规则不能为空')
  validateAudienceRule(opts.rule)

  const maxEndDate = opts.maxEndDate !== undefined ? opts.maxEndDate : getYesterdayDateStr(opts.now)
  if (!isValidDateOnly(maxEndDate)) throw new Error('maxEndDate 必须是合法的 YYYY-MM-DD 日期')

  const baseSql = buildBaseUsersSubquery({
    appId: opts.rule.appId || opts.appId,
    profileAsOf: opts.rule.profileAsOf || opts.profileAsOf,
  }, session)

  const groupExprs: string[] = []
  for (const group of opts.rule.conditionGroups) {
    const condSqls = group.conditions.map(condition => {
      if (condition.type === SegmentConditionType.PROPERTY) {
        const propertyCond = condition as IPortraitPropertyCondition
        const filter = propertyCond.filter
        const property = userMeta.get(filter.propertyName)
        if (!property) {
          throw new Error(`用户属性不存在或尚未上报：${filter.propertyName || '(空属性名)'}`)
        }
        if (property.typeConflict) {
          throw new Error(`属性存在类型冲突，暂不能分析：${property.propertyName}`)
        }
        return buildUserPropertyFilterSql(filter, property, session, {
          profile: 'u.profile_json',
          userId: 'u.user_id',
        })
      }
      const behaviorCond = condition as IPortraitBehaviorCondition
      return buildBehaviorConditionPredicate(behaviorCond, session, eventMeta, maxEndDate)
    })
    const joiner = group.logic === ConditionLogic.OR ? ' OR ' : ' AND '
    groupExprs.push(`(${condSqls.join(joiner)})`)
  }

  const whereExpr = groupExprs.join(' AND ')
  return `SELECT u.user_key, u.event_match_key, u.app_id, u.user_id, u.web_site FROM (${baseSql}) AS u WHERE ${whereExpr}`
}

function errorResult(err: unknown): ISqlGenerateResult {
  return { sql: '', params: {}, error: err instanceof Error ? err.message : String(err) }
}

export function generateRuleUserSetSql(
  input: IRuleUserSetBuildOptions & {
    sampleRate?: number
    userProperties?: IUserPropertyListItem[]
    eventProperties?: IEventPropertyMeta[]
  },
): ISqlGenerateResult {
  const session = createSqlSession()
  try {
    if (!isPlainObject(input)) throw new Error('查询参数不能为空')
    const userMeta = buildUserMetaMap(input.userProperties)
    const eventMeta = buildEventMetaMap(input.eventProperties)
    const ruleSub = buildRuleUserSetSubquery(input, userMeta, eventMeta, session)
    const finalSub = buildSampledUserSetSubquery(ruleSub, input.sampleRate, session)
    const sql = `SELECT user_key, event_match_key, app_id, user_id, web_site FROM (${finalSub}) AS audience_u`
    return { sql, params: pickUsedParams(sql, session.params) }
  } catch (err) {
    return errorResult(err)
  }
}

export function generateSegmentMemberUserSetSql(input: {
  segmentId: string
  snapshotId: string
  sampleRate?: number
}): ISqlGenerateResult {
  const session = createSqlSession()
  try {
    if (!isPlainObject(input)) throw new Error('查询参数不能为空')
    if (typeof input.segmentId !== 'string' || !input.segmentId.trim()) {
      throw new Error('segmentId 必须是非空字符串')
    }
    if (typeof input.snapshotId !== 'string' || !input.snapshotId.trim()) {
      throw new Error('snapshotId 必须是非空字符串')
    }
    const segParam = bindParam(session, 'segment_id', input.segmentId, 'String')
    const snapParam = bindParam(session, 'snapshot_id', input.snapshotId, 'String')
    const memberSql = `SELECT concat(app_id, '|', user_id) AS user_key, concat(web_site, '|', user_id) AS event_match_key, app_id, user_id, web_site FROM probe_x.user_portrait_segment_members WHERE segment_id = ${segParam} AND snapshot_id = ${snapParam} GROUP BY user_key, event_match_key, app_id, user_id, web_site`
    const finalSub = buildSampledUserSetSubquery(memberSql, input.sampleRate, session)
    const sql = `SELECT user_key, event_match_key, app_id, user_id, web_site FROM (${finalSub}) AS audience_u`
    return { sql, params: pickUsedParams(sql, session.params) }
  } catch (err) {
    return errorResult(err)
  }
}

export function generateSegmentMemberInsertSql(input: {
  segmentId: string
  snapshotId: string
  rule: IPortraitAudienceRule
  appId?: string
  profileAsOf?: string
  maxEndDate?: string
  now?: Date
  userProperties?: IUserPropertyListItem[]
  eventProperties?: IEventPropertyMeta[]
}): ISqlGenerateResult {
  const session = createSqlSession()
  try {
    if (!isPlainObject(input)) throw new Error('查询参数不能为空')
    if (typeof input.segmentId !== 'string' || !input.segmentId.trim()) {
      throw new Error('segmentId 必须是非空字符串')
    }
    if (typeof input.snapshotId !== 'string' || !input.snapshotId.trim()) {
      throw new Error('snapshotId 必须是非空字符串')
    }
    const userMeta = buildUserMetaMap(input.userProperties)
    const eventMeta = buildEventMetaMap(input.eventProperties)
    const ruleSub = buildRuleUserSetSubquery({
      rule: input.rule,
      appId: input.appId,
      profileAsOf: input.profileAsOf,
      maxEndDate: input.maxEndDate,
      now: input.now,
    }, userMeta, eventMeta, session)
    const segParam = bindParam(session, 'segment_id', input.segmentId, 'String')
    const snapParam = bindParam(session, 'snapshot_id', input.snapshotId, 'String')
    const sql = `INSERT INTO probe_x.user_portrait_segment_members (segment_id, snapshot_id, app_id, user_id, web_site) SELECT ${segParam}, ${snapParam}, sub.app_id, sub.user_id, sub.web_site FROM (${ruleSub}) AS sub`
    return { sql, params: pickUsedParams(sql, session.params) }
  } catch (err) {
    return errorResult(err)
  }
}
