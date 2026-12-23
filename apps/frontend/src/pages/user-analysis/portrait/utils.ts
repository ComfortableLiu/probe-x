import {
  AggregatorCompareType,
  BehaviorAggregator,
  CompareText,
  ConditionLogic,
  DEFAULT_PORTRAIT_TOP_N,
  MAX_PORTRAIT_BEHAVIOR_DIMENSIONS,
  MAX_PORTRAIT_COMPARISONS,
  MAX_PORTRAIT_CROSS_AXIS_LIMIT,
  MAX_PORTRAIT_CROSS_DIMENSIONS,
  MAX_PORTRAIT_NUMERIC_BUCKETS,
  MAX_PORTRAIT_PROPERTY_DIMENSIONS,
  MAX_PORTRAIT_RETURNED_BUCKETS,
  MetaPropertyType,
  SegmentConditionType,
} from '@probe-x/shared-types/src'
import type {
  IAttributionAnalysisFilter,
  IPermissionRes,
  IPortraitAudienceRule,
  IPortraitBucketDef,
  IPortraitCardDisplayConfig,
  IPortraitDimensionResult,
  IPortraitFeature,
  IPortraitMetricValue,
  IPortraitQueryReq,
  IPortraitRuleCondition,
  IUserPropertyListItem,
  IUserPropertyNumericBucket,
  PortraitAudienceSource,
  PortraitChartType,
  PortraitDimensionConfig,
  PortraitSortRule,
  PortraitTgiBaselineSource,
  PortraitViewMode,
  UserPropertyDateGranularity,
} from '@probe-x/shared-types/src'
import type { EChartsOption } from 'echarts'
import type {
  ICardViewModel,
  IPortraitAudienceDraft,
  IPortraitDraft,
  ISelectedBucketRow,
  ISignificantFeatureItem,
} from './type'

type ValidateCtx = {
  userProperties: IUserPropertyListItem[]
  eventProperties?: Array<{ propertyName: string; propertyType: MetaPropertyType }>
  now?: Date
}

const VALID_DATE_GRANULARITIES: UserPropertyDateGranularity[] = ['NONE', 'DAY', 'WEEK', 'MONTH', 'YEAR']
const TOP_N_OTHER_KEY = '__topn_other__'

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function formatUtcYmd(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
}

export function getYesterdayDateStr(now?: Date): string {
  const shifted = new Date((now || new Date()).getTime() + 8 * 3600 * 1000)
  const y = shifted.getUTCFullYear()
  const m = shifted.getUTCMonth() + 1
  const d = shifted.getUTCDate()
  return formatUtcYmd(new Date(Date.UTC(y, m - 1, d - 1)))
}

export function addCalendarDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return formatUtcYmd(new Date(Date.UTC(y, m - 1, d + days)))
}

export function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function formatPercent(ratio?: number | null): string {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return '-'
  return `${(ratio * 100).toFixed(2)}%`
}

export function formatTgi(tgi?: number | null): string {
  if (typeof tgi !== 'number' || !Number.isFinite(tgi)) return '-'
  return tgi.toFixed(2)
}

export function computeTgiValue(targetRatio: number, baselineRatio?: number | null): number | null {
  if (
    typeof baselineRatio !== 'number'
    || !Number.isFinite(baselineRatio)
    || baselineRatio <= 0
    || typeof targetRatio !== 'number'
    || !Number.isFinite(targetRatio)
  ) {
    return null
  }
  return Number(((targetRatio / baselineRatio) * 100).toFixed(2))
}

function hasAdminRole(permissionInfo?: IPermissionRes | null): boolean {
  const roles = permissionInfo?.roles
  if (!Array.isArray(roles)) return false
  return roles.some(role => role && (role.roleKey === 'admin' || role.roleKey === 'super_admin'))
}

function hasPermissionKey(permissionInfo: IPermissionRes | null | undefined, key: string): boolean {
  const perms = permissionInfo?.allPermissions
  if (!Array.isArray(perms)) return false
  return perms.some(item => item && item.permissionKey === key)
}

export function canViewPortraitAnalysis(permissionInfo?: IPermissionRes | null): boolean {
  return hasAdminRole(permissionInfo) || hasPermissionKey(permissionInfo, 'data:analysis:view')
}

export function canExportPortraitData(permissionInfo?: IPermissionRes | null): boolean {
  return hasAdminRole(permissionInfo) || hasPermissionKey(permissionInfo, 'data:analysis:export')
}

export function stableStringify(value: unknown): string {
  if (value === undefined) return 'null'
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) {
    return `[${value.map(item => stableStringify(item)).join(',')}]`
  }
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).filter(key => obj[key] !== undefined).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(obj[key])}`).join(',')}}`
}

export function hashString(input: string): string {
  let hash = 5381
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function hashAudienceDraft(source: {
  appId?: string
  profileAsOf?: string
  sampleRate?: number
  source: PortraitAudienceSource
}): string {
  const normalizedSource: PortraitAudienceSource = source.source?.type === 'RULE'
    ? { type: 'RULE', rule: normalizeAudienceRule(source.source.rule) }
    : source.source?.type === 'SEGMENT'
      ? { type: 'SEGMENT', segmentId: String(source.source.segmentId || '').trim() }
      : source.source
  return hashString(stableStringify({
    appId: source.appId || '',
    profileAsOf: source.profileAsOf || '',
    sampleRate: source.sampleRate ?? 1,
    source: normalizedSource,
  }))
}

export function createDefaultDisplay(kind: 'PROPERTY' | 'CROSS' | 'BEHAVIOR'): IPortraitCardDisplayConfig {
  return {
    chartType: kind === 'CROSS' ? 'HEATMAP' : 'COLUMN',
    viewMode: 'INDEPENDENT',
    sortRule: 'DEFAULT',
    topN: DEFAULT_PORTRAIT_TOP_N,
    showTgi: true,
    metricMode: 'RATIO',
  }
}

export function createEmptyRule(): IPortraitAudienceRule {
  return {
    conditionGroups: [{ logic: ConditionLogic.AND, conditions: [] }],
  }
}

export function createInitialAudienceDraft(localId: string, source: 'RULE' | 'SEGMENT' = 'RULE', name = '目标人群'): IPortraitAudienceDraft {
  return {
    localId,
    name,
    source,
    rule: createEmptyRule(),
  }
}

export function createComparisonAudienceDraft(localId: string, index: number): IPortraitAudienceDraft {
  return {
    localId,
    name: `对比人群${index + 1}`,
    source: 'RULE',
    rule: createEmptyRule(),
  }
}

export function createInitialPortraitDraft(): IPortraitDraft {
  return {
    sampleRate: 1,
    enableTgi: false,
    tgiBaseline: { type: 'ALL' },
    target: createInitialAudienceDraft('target-audience', 'RULE', '目标人群'),
    comparisons: [],
    dimensions: [],
  }
}

export function isAudienceDraftReady(draft: IPortraitAudienceDraft): boolean {
  if (!draft || typeof draft !== 'object') return false
  if (draft.source === 'SEGMENT') {
    return typeof draft.segmentId === 'string' && draft.segmentId.trim().length > 0
  }
  if (draft.source === 'RULE') {
    const groups = draft.rule?.conditionGroups
    return Array.isArray(groups) && groups.some(group => Array.isArray(group?.conditions) && group.conditions.length > 0)
  }
  return false
}

export function normalizeAudienceRule(rule: IPortraitAudienceRule): IPortraitAudienceRule {
  const sourceGroups = Array.isArray(rule?.conditionGroups) ? rule.conditionGroups : []
  const conditionGroups = sourceGroups.map(group => ({
    logic: group.logic,
    conditions: (Array.isArray(group.conditions) ? group.conditions : []).map((cond): IPortraitRuleCondition => {
      if (cond.type === SegmentConditionType.PROPERTY) {
        const filter = cond.filter || ({} as IAttributionAnalysisFilter)
        const normalizedFilter = {
          propertyName: filter.propertyName,
          propertyType: filter.propertyType,
          compareType: filter.compareType,
        } as IAttributionAnalysisFilter
        if (filter.propertyValue !== undefined) {
          normalizedFilter.propertyValue = filter.propertyValue
        }
        return {
          type: SegmentConditionType.PROPERTY,
          filter: normalizedFilter,
        }
      }
      const behaviorCond = cond as Extract<IPortraitRuleCondition, { type: SegmentConditionType.BEHAVIOR }>
      const base = {
        type: SegmentConditionType.BEHAVIOR as const,
        eventName: String(behaviorCond.eventName || '').trim(),
        aggregator: behaviorCond.aggregator,
        ...(Array.isArray(behaviorCond.filters) && behaviorCond.filters.length > 0 ? { filters: behaviorCond.filters.map(f => ({ ...f })) } : {}),
        timeRange: [behaviorCond.timeRange?.[0], behaviorCond.timeRange?.[1]] as [string, string],
      }
      if (behaviorCond.aggregator === BehaviorAggregator.COUNT) {
        return {
          ...base,
          compareType: behaviorCond.compareType,
          compareValue: behaviorCond.compareValue,
        }
      }
      if (behaviorCond.aggregator === BehaviorAggregator.SUM) {
        return {
          ...base,
          compareType: behaviorCond.compareType,
          compareValue: behaviorCond.compareValue,
          metricPropertyName: behaviorCond.metricPropertyName,
        }
      }
      return base
    }),
  }))
  return {
    conditionGroups,
    ...(typeof rule?.appId === 'string' && rule.appId.trim() ? { appId: rule.appId.trim() } : {}),
    ...(typeof rule?.profileAsOf === 'string' && rule.profileAsOf.trim() ? { profileAsOf: rule.profileAsOf } : {}),
  }
}

export function buildAudienceSource(draft: IPortraitAudienceDraft): PortraitAudienceSource {
  if (draft.source === 'SEGMENT') {
    return { type: 'SEGMENT', segmentId: (draft.segmentId || '').trim() }
  }
  return { type: 'RULE', rule: normalizeAudienceRule(draft.rule) }
}

function clampTopN(topN?: number): number {
  if (typeof topN !== 'number' || !Number.isFinite(topN) || topN <= 0) return DEFAULT_PORTRAIT_TOP_N
  return Math.min(MAX_PORTRAIT_RETURNED_BUCKETS, Math.max(1, Math.floor(topN)))
}

function normalizeTgiBaseline(baseline?: PortraitTgiBaselineSource | null): PortraitTgiBaselineSource {
  if (!baseline) return { type: 'ALL' }
  if (baseline.type === 'RULE') {
    return { type: 'RULE', rule: normalizeAudienceRule(baseline.rule) }
  }
  if (baseline.type === 'SEGMENT') {
    return { type: 'SEGMENT', segmentId: String(baseline.segmentId || '').trim() }
  }
  return { type: 'ALL' }
}

function normalizeDimensionForQuery(d: PortraitDimensionConfig): PortraitDimensionConfig {
  const display = {
    ...createDefaultDisplay(d.kind),
    ...(d.display || {}),
    topN: clampTopN(d.display?.topN),
  }
  const common = {
    id: d.id,
    ...(d.title !== undefined ? { title: d.title } : {}),
    display,
    ...(typeof d.profileAsOf === 'string' && d.profileAsOf.trim() ? { profileAsOf: d.profileAsOf } : {}),
  }
  if (d.kind === 'PROPERTY') {
    const isNumeric = d.propertyType === MetaPropertyType.NUMBER || d.propertyType === MetaPropertyType.FLOAT
    const numericMode = isNumeric ? (d.numericMode || 'DISCRETE') : 'DISCRETE'
    return {
      ...common,
      kind: 'PROPERTY',
      propertyName: d.propertyName,
      propertyType: d.propertyType,
      numericMode,
      ...(isNumeric && numericMode === 'CUSTOM' ? { numericBuckets: (d.numericBuckets || []).map(b => ({ ...b })) } : {}),
      ...(d.propertyType === MetaPropertyType.DATE ? { dateGranularity: d.dateGranularity || 'NONE' } : {}),
    }
  }
  if (d.kind === 'CROSS') {
    const rowMode = d.rowProperty.numericMode || 'DISCRETE'
    const colMode = d.columnProperty.numericMode || 'DISCRETE'
    return {
      ...common,
      kind: 'CROSS',
      rowProperty: {
        propertyName: d.rowProperty.propertyName,
        numericMode: rowMode,
        ...(rowMode === 'CUSTOM' ? { numericBuckets: (d.rowProperty.numericBuckets || []).map(b => ({ ...b })) } : {}),
        dateGranularity: d.rowProperty.dateGranularity || 'NONE',
      },
      columnProperty: {
        propertyName: d.columnProperty.propertyName,
        numericMode: colMode,
        ...(colMode === 'CUSTOM' ? { numericBuckets: (d.columnProperty.numericBuckets || []).map(b => ({ ...b })) } : {}),
        dateGranularity: d.columnProperty.dateGranularity || 'NONE',
      },
      ...(d.crossAxisTopN !== undefined ? { crossAxisTopN: d.crossAxisTopN } : {}),
    }
  }
  const behaviorBase = {
    ...common,
    kind: 'BEHAVIOR' as const,
    eventName: d.eventName,
    ...(Array.isArray(d.filters) && d.filters.length > 0 ? { filters: d.filters.map(f => ({ ...f })) } : {}),
    timeRange: [d.timeRange[0], d.timeRange[1]] as [string, string],
  }
  if (d.behaviorMode === 'BEHAVIOR_METRIC') {
    const numericMode = d.numericMode || 'DISCRETE'
    return {
      ...behaviorBase,
      behaviorMode: 'BEHAVIOR_METRIC',
      metric: d.metric,
      ...(d.metric === 'SUM' && d.metricPropertyName !== undefined ? { metricPropertyName: d.metricPropertyName } : {}),
      numericMode,
      ...(numericMode === 'CUSTOM' ? { numericBuckets: (d.numericBuckets || []).map(b => ({ ...b })) } : {}),
    }
  }
  return {
    ...behaviorBase,
    behaviorMode: 'EVENT_PROPERTY',
    propertyName: d.propertyName,
    ...(d.propertyType !== undefined ? { propertyType: d.propertyType } : {}),
    valueMode: d.valueMode,
  }
}

export function buildPortraitQuery(draft: IPortraitDraft): IPortraitQueryReq {
  return {
    ...(typeof draft.appId === 'string' && draft.appId.trim() ? { appId: draft.appId.trim() } : {}),
    target: buildAudienceSource(draft.target),
    comparisons: (draft.comparisons || []).map(buildAudienceSource),
    dimensions: (draft.dimensions || []).map(normalizeDimensionForQuery),
    sampleRate: draft.sampleRate,
    ...(typeof draft.profileAsOf === 'string' && draft.profileAsOf.trim() ? { profileAsOf: draft.profileAsOf } : {}),
    enableTgi: Boolean(draft.enableTgi),
    ...(draft.enableTgi ? { tgiBaseline: normalizeTgiBaseline(draft.tgiBaseline) } : {}),
  }
}

function hasFilterValue(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length > 0 && value.every(item => hasFilterValue(item))
  }
  if (value === null || value === undefined) return false
  if (typeof value === 'object') return false
  return String(value).trim() !== ''
}

function hasRangeBoundary(range?: { min: number | null; max: number | null }): boolean {
  if (!range) return false
  const min = range.min ?? null
  const max = range.max ?? null
  return min !== null || max !== null
}

function validateNumericBucketsClient(buckets: IUserPropertyNumericBucket[] | undefined): string | null {
  if (!Array.isArray(buckets) || buckets.length < 1 || buckets.length > MAX_PORTRAIT_NUMERIC_BUCKETS) {
    return `自定义数值分组区间数量必须在 1 到 ${MAX_PORTRAIT_NUMERIC_BUCKETS} 个之间`
  }
  const normalized: Array<{ min: number | null; max: number | null }> = []
  for (const bucket of buckets) {
    if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) {
      return '数值分组区间格式不正确'
    }
    const min = bucket.min === undefined ? null : bucket.min
    const max = bucket.max === undefined ? null : bucket.max
    if (min === null && max === null) {
      return '数值分组区间至少需要一个边界（min/max 不能同时为空）'
    }
    if (min !== null && (typeof min !== 'number' || !Number.isFinite(min))) {
      return '数值分组区间下端必须是有限数字'
    }
    if (max !== null && (typeof max !== 'number' || !Number.isFinite(max))) {
      return '数值分组区间上端必须是有限数字'
    }
    if (min !== null && max !== null && min >= max) {
      return '数值分组区间下端必须小于上端（区间上下界不合法）'
    }
    normalized.push({ min, max })
  }
  for (let left = 0; left < normalized.length; left++) {
    for (let right = left + 1; right < normalized.length; right++) {
      const a = normalized[left]
      const b = normalized[right]
      const overlaps = (a.min === null || b.max === null || a.min < b.max)
        && (b.min === null || a.max === null || b.min < a.max)
      if (overlaps) return '自定义数值分组区间不能重叠'
    }
  }
  return null
}

function validateFilterValueClient(filter: IAttributionAnalysisFilter, propMetaType?: MetaPropertyType): string | null {
  if (!filter || typeof filter !== 'object') return '筛选条件格式不正确'
  if (typeof filter.compareType !== 'string' || !Object.prototype.hasOwnProperty.call(CompareText, filter.compareType)) {
    return '筛选比较方式不合法'
  }
  const metaType = propMetaType || filter.propertyType
  if (filter.compareType === 'RANGE') {
    const pv = filter.propertyValue
    if (!Array.isArray(pv) || pv.length !== 2 || !hasFilterValue(pv[0]) || !hasFilterValue(pv[1])) {
      return '筛选区间值必须填写完整的两个端点'
    }
  } else if (!hasFilterValue(filter.propertyValue)) {
    return '筛选值不能为空'
  }

  const values = Array.isArray(filter.propertyValue) ? filter.propertyValue : [filter.propertyValue]
  if (metaType === MetaPropertyType.NUMBER || metaType === MetaPropertyType.FLOAT) {
    for (const v of values) {
      if (typeof v === 'boolean' || String(v).trim() === '' || !Number.isFinite(Number(v))) {
        return '数值筛选值必须是有效数字'
      }
    }
  }
  if (metaType === MetaPropertyType.BOOLEAN) {
    const allowedBool: Array<boolean | number | string> = [true, false, 1, 0, '1', '0', 'true', 'false']
    for (const v of values) {
      if (!allowedBool.some(item => item === v)) return '布尔筛选值只能是 true/false/1/0'
    }
  }
  if (filter.compareType === 'REGEX') {
    if (metaType !== MetaPropertyType.STRING) return '正则筛选只支持字符串属性'
    if (typeof filter.propertyValue !== 'string' || filter.propertyValue.length > 200) {
      return '正则表达式长度不能超过 200 个字符'
    }
    try {
      new RegExp(filter.propertyValue)
    } catch {
      return '正则表达式格式不正确'
    }
  }
  return null
}

function validateTimeRangeClient(timeRange: unknown, maxEndDate: string, label: string): string | null {
  if (
    !Array.isArray(timeRange)
    || timeRange.length !== 2
    || !isValidDateOnly(timeRange[0])
    || !isValidDateOnly(timeRange[1])
    || timeRange[0] > timeRange[1]
  ) {
    return `${label}：行为时间范围不合法（需为 YYYY-MM-DD 且开始日期不晚于结束日期）`
  }
  if (timeRange[1] > maxEndDate) {
    return `${label}：行为数据按离线清洗统计至昨日（T+1），结束日期不能晚于昨天`
  }
  return null
}

function validateEventFiltersClient(filters: unknown, label: string): string | null {
  if (filters === undefined) return null
  if (!Array.isArray(filters)) return `${label}：事件筛选条件必须是数组`
  for (const filter of filters) {
    if (!filter || typeof filter !== 'object' || typeof filter.propertyName !== 'string' || !filter.propertyName.trim()) {
      return `${label}：事件筛选属性名不能为空`
    }
    const err = validateFilterValueClient(filter, filter.propertyType)
    if (err) return `${label}：${err}`
  }
  return null
}

function validateMetricPropertyClient(
  metricPropertyName: unknown,
  ctx: ValidateCtx,
  label: string,
  required: boolean,
): string | null {
  const hasName = typeof metricPropertyName === 'string' && metricPropertyName.trim().length > 0
  if (!hasName) {
    return required ? `${label}：SUM 指标属性名不能为空` : null
  }
  if (Array.isArray(ctx.eventProperties) && ctx.eventProperties.length > 0) {
    const meta = ctx.eventProperties.find(item => item.propertyName === String(metricPropertyName).trim())
    if (!meta || (meta.propertyType !== MetaPropertyType.NUMBER && meta.propertyType !== MetaPropertyType.FLOAT)) {
      return `${label}：SUM/指标属性 ${String(metricPropertyName)} 不存在或不是数值（number/float）类型`
    }
  }
  return null
}

function validateAudienceDraftClient(
  aud: IPortraitAudienceDraft,
  label: string,
  ctx: ValidateCtx,
  maxEndDate: string,
): string | null {
  if (!aud || typeof aud !== 'object') return `${label}：人群配置无效`
  if (aud.source === 'SEGMENT') {
    if (typeof aud.segmentId !== 'string' || !aud.segmentId.trim()) {
      return `${label}：请选择已有分群`
    }
    return null
  }
  if (aud.source !== 'RULE') return `${label}：人群来源类型不合法`
  const groups = aud.rule?.conditionGroups
  if (!Array.isArray(groups) || groups.length === 0) {
    return `${label}：请至少配置一个条件组`
  }
  for (const group of groups) {
    if (!group || (group.logic !== ConditionLogic.AND && group.logic !== ConditionLogic.OR)) {
      return `${label}：条件组逻辑关系只能是 AND 或 OR`
    }
    if (!Array.isArray(group.conditions) || group.conditions.length === 0) {
      return `${label}：条件组不能为空`
    }
    for (const cond of group.conditions) {
      if (!cond || typeof cond !== 'object') return `${label}：筛选条件格式不正确`
      if (cond.type === SegmentConditionType.PROPERTY) {
        const filter = cond.filter
        const name = filter?.propertyName
        if (typeof name !== 'string' || !name.trim()) return `${label}：用户属性名不能为空`
        const meta = (ctx.userProperties || []).find(item => item.propertyName === name)
        if (!meta) return `${label}：用户属性 ${name} 不存在`
        if (meta.typeConflict) return `${label}：用户属性 ${name} 存在类型冲突`
        const err = validateFilterValueClient(filter, meta.propertyType)
        if (err) return `${label}：${err}`
        continue
      }
      if (cond.type === SegmentConditionType.BEHAVIOR) {
        const eventName = typeof cond.eventName === 'string' ? cond.eventName.trim() : ''
        if (!eventName || eventName.length > 255) {
          return `${label}：行为事件名不能为空且长度不能超过 255`
        }
        const timeErr = validateTimeRangeClient(cond.timeRange, maxEndDate, label)
        if (timeErr) return timeErr
        if (!Object.values(BehaviorAggregator).includes(cond.aggregator)) {
          return `${label}：行为聚合方式不合法`
        }
        if (cond.aggregator === BehaviorAggregator.COUNT) {
          if (
            !Object.values(AggregatorCompareType).includes(cond.compareType as AggregatorCompareType)
            || typeof cond.compareValue !== 'number'
            || !Number.isInteger(cond.compareValue)
            || cond.compareValue < 0
          ) {
            return `${label}：COUNT 必须指定合法比较方式且比较值为大于等于 0 的整数`
          }
        }
        if (cond.aggregator === BehaviorAggregator.SUM) {
          if (!Object.values(AggregatorCompareType).includes(cond.compareType as AggregatorCompareType)) {
            return `${label}：SUM 必须指定合法比较方式`
          }
          if (typeof cond.compareValue !== 'number' || !Number.isFinite(cond.compareValue)) {
            return `${label}：SUM 比较值必须是有限数字`
          }
        }
        if (cond.aggregator === BehaviorAggregator.SUM) {
          const metricErr = validateMetricPropertyClient(cond.metricPropertyName, ctx, label, true)
          if (metricErr) return metricErr
        }
        const filterErr = validateEventFiltersClient(cond.filters, label)
        if (filterErr) return filterErr
        continue
      }
      return `${label}：不支持的条件类型`
    }
  }
  return null
}

function validateDateGranularityClient(
  granularity: UserPropertyDateGranularity | undefined,
  propertyType: MetaPropertyType | undefined,
  label: string,
): string | null {
  if (granularity === undefined) return null
  if (!VALID_DATE_GRANULARITIES.includes(granularity)) return `${label}：日期粒度不合法`
  if (granularity !== 'NONE' && propertyType !== MetaPropertyType.DATE) {
    return `${label}：只有日期属性支持非 NONE 日期粒度分组`
  }
  return null
}

function validateAxisGroupingClient(
  axis: { propertyName: string; numericMode?: string; numericBuckets?: IUserPropertyNumericBucket[]; dateGranularity?: UserPropertyDateGranularity },
  meta: IUserPropertyListItem,
  label: string,
): string | null {
  if (axis.numericMode === 'CUSTOM') {
    const isNumeric = meta.propertyType === MetaPropertyType.NUMBER || meta.propertyType === MetaPropertyType.FLOAT
    if (!isNumeric) return `${label}：非数值属性 ${axis.propertyName} 不支持自定义数值区间`
    const err = validateNumericBucketsClient(axis.numericBuckets)
    if (err) return `${label}：${err}`
  }
  return validateDateGranularityClient(axis.dateGranularity, meta.propertyType, label)
}

export function validatePortraitDraft(
  draft: IPortraitDraft,
  ctx: { userProperties: IUserPropertyListItem[]; eventProperties?: Array<{ propertyName: string; propertyType: MetaPropertyType }>; now?: Date },
): string | null {
  if (!draft || typeof draft !== 'object') return '画像配置不能为空'
  const safeCtx: ValidateCtx = {
    userProperties: Array.isArray(ctx?.userProperties) ? ctx.userProperties : [],
    eventProperties: ctx?.eventProperties,
    now: ctx?.now,
  }
  const maxEndDate = getYesterdayDateStr(safeCtx.now)

  const targetErr = validateAudienceDraftClient(draft.target, draft.target?.name || '目标人群', safeCtx, maxEndDate)
  if (targetErr) return targetErr

  if (!Array.isArray(draft.comparisons) || draft.comparisons.length > MAX_PORTRAIT_COMPARISONS) {
    return `最多支持 ${MAX_PORTRAIT_COMPARISONS} 个对比人群`
  }
  for (const comp of draft.comparisons) {
    const compErr = validateAudienceDraftClient(comp, comp?.name || '对比人群', safeCtx, maxEndDate)
    if (compErr) return compErr
  }

  if (typeof draft.sampleRate !== 'number' || !Number.isFinite(draft.sampleRate) || draft.sampleRate <= 0 || draft.sampleRate > 1) {
    return '抽样比例必须在 0 到 100% 之间'
  }
  if (draft.profileAsOf !== undefined && !isValidDateOnly(draft.profileAsOf)) {
    return '画像快照日期 profileAsOf 必须是合法的 YYYY-MM-DD 日期'
  }

  if (draft.enableTgi) {
    const baseline = draft.tgiBaseline as PortraitTgiBaselineSource | undefined
    if (!baseline || typeof baseline !== 'object') return '开启 TGI 时必须配置有效的 TGI 基准'
    if (baseline.type !== 'ALL') {
      const pseudo: IPortraitAudienceDraft = baseline.type === 'RULE'
        ? { localId: 'tgi-baseline', name: 'TGI 基准', source: 'RULE', rule: baseline.rule }
        : baseline.type === 'SEGMENT'
          ? { localId: 'tgi-baseline', name: 'TGI 基准', source: 'SEGMENT', segmentId: baseline.segmentId, rule: createEmptyRule() }
          : null
      if (!pseudo) return 'TGI 基准类型不合法'
      const baseErr = validateAudienceDraftClient(pseudo, 'TGI 基准', safeCtx, maxEndDate)
      if (baseErr) return baseErr
    }
  }

  const dimensions = draft.dimensions
  if (!Array.isArray(dimensions) || dimensions.length === 0) {
    return '请至少添加 1 个画像信息'
  }
  const ids = new Set<string>()
  for (const dim of dimensions) {
    if (!dim || typeof dim !== 'object' || typeof dim.id !== 'string' || !dim.id.trim()) {
      return '画像信息 ID 不能为空'
    }
    if (ids.has(dim.id)) return `画像信息 ID 重复：${dim.id}`
    ids.add(dim.id)
    if (dim.profileAsOf !== undefined && !isValidDateOnly(dim.profileAsOf)) {
      return `画像 ${dim.id} 的快照日期不合法`
    }
  }

  const propertyDims = dimensions.filter(d => d.kind === 'PROPERTY')
  const crossDims = dimensions.filter(d => d.kind === 'CROSS')
  const behaviorDims = dimensions.filter(d => d.kind === 'BEHAVIOR')
  if (propertyDims.length > MAX_PORTRAIT_PROPERTY_DIMENSIONS) {
    return `用户属性画像最多支持 ${MAX_PORTRAIT_PROPERTY_DIMENSIONS} 个`
  }
  if (crossDims.length > MAX_PORTRAIT_CROSS_DIMENSIONS) {
    return `交叉分析最多支持 ${MAX_PORTRAIT_CROSS_DIMENSIONS} 个`
  }
  if (behaviorDims.length > MAX_PORTRAIT_BEHAVIOR_DIMENSIONS) {
    return `行为画像最多支持 ${MAX_PORTRAIT_BEHAVIOR_DIMENSIONS} 个`
  }
  if (propertyDims.length + crossDims.length + behaviorDims.length !== dimensions.length) {
    return '存在不支持的画像维度类型'
  }

  const seenPropertyNames = new Set<string>()
  for (const dim of propertyDims) {
    if (dim.propertyName === 'user_id') return 'user_id 不适合作为画像分布维度'
    const meta = safeCtx.userProperties.find(item => item.propertyName === dim.propertyName)
    if (!meta) return `用户属性 ${dim.propertyName} 不存在`
    if (meta.typeConflict) return `用户属性 ${dim.propertyName} 存在类型冲突，暂不能分析`
    if (seenPropertyNames.has(dim.propertyName)) return `用户属性 ${dim.propertyName} 重复添加`
    seenPropertyNames.add(dim.propertyName)
    const err = validateAxisGroupingClient(dim, meta, `属性 ${dim.propertyName}`)
    if (err) return err
  }

  for (const dim of crossDims) {
    const rowName = dim.rowProperty?.propertyName
    const colName = dim.columnProperty?.propertyName
    if (rowName === 'user_id' || colName === 'user_id') return 'user_id 不适合作为画像分布维度'
    if (typeof rowName !== 'string' || !rowName || typeof colName !== 'string' || !colName) {
      return '交叉分析必须配置行属性和列属性'
    }
    if (rowName === colName) return `交叉分析行属性与列属性不能相同：${rowName}`
    const rowMeta = safeCtx.userProperties.find(item => item.propertyName === rowName)
    const colMeta = safeCtx.userProperties.find(item => item.propertyName === colName)
    if (!rowMeta || !colMeta) return `交叉属性不存在：${!rowMeta ? rowName : colName}`
    if (rowMeta.typeConflict || colMeta.typeConflict) return `交叉属性存在类型冲突：${rowMeta.typeConflict ? rowName : colName}`
    const rowErr = validateAxisGroupingClient(dim.rowProperty, rowMeta, `交叉行属性 ${rowName}`)
    if (rowErr) return rowErr
    const colErr = validateAxisGroupingClient(dim.columnProperty, colMeta, `交叉列属性 ${colName}`)
    if (colErr) return colErr
    if (dim.crossAxisTopN !== undefined) {
      if (!Number.isInteger(dim.crossAxisTopN) || dim.crossAxisTopN < 1 || dim.crossAxisTopN > MAX_PORTRAIT_CROSS_AXIS_LIMIT) {
        return `交叉轴 TopN 必须是 1 到 ${MAX_PORTRAIT_CROSS_AXIS_LIMIT} 之间的整数`
      }
    }
  }

  for (const dim of behaviorDims) {
    const eventName = typeof dim.eventName === 'string' ? dim.eventName.trim() : ''
    if (!eventName || eventName.length > 255) return '行为画像事件名不能为空且不超过 255 个字符'
    const timeErr = validateTimeRangeClient(dim.timeRange, maxEndDate, `行为画像 ${eventName}`)
    if (timeErr) return timeErr
    const filterErr = validateEventFiltersClient(dim.filters, `行为画像 ${eventName}`)
    if (filterErr) return filterErr
    if (dim.behaviorMode === 'BEHAVIOR_METRIC') {
      if (dim.metric !== 'COUNT' && dim.metric !== 'SUM') return `行为画像 ${eventName} 指标只能是 COUNT 或 SUM`
      if (dim.metric === 'SUM') {
        const metricErr = validateMetricPropertyClient(dim.metricPropertyName, safeCtx, `行为画像 ${eventName}`, true)
        if (metricErr) return metricErr
      }
      if (dim.numericMode === 'CUSTOM') {
        const bucketErr = validateNumericBucketsClient(dim.numericBuckets)
        if (bucketErr) return `行为画像 ${eventName}：${bucketErr}`
      }
      continue
    }
    if (dim.behaviorMode === 'EVENT_PROPERTY') {
      const propName = typeof dim.propertyName === 'string' ? dim.propertyName.trim() : ''
      if (!propName) return `行为画像 ${eventName} 事件属性名不能为空`
      if (Array.isArray(safeCtx.eventProperties) && safeCtx.eventProperties.length > 0) {
        const evMeta = safeCtx.eventProperties.find(item => item.propertyName === propName)
        if (!evMeta) return `行为画像 ${eventName} 事件属性 ${propName} 不存在`
      }
      if (!['FIRST', 'LAST', 'REACH'].includes(dim.valueMode)) {
        return `行为画像 ${eventName} 事件属性取值模式不合法`
      }
      continue
    }
    return `行为画像 ${eventName} 模式不合法`
  }

  return null
}

export function buildCrossCellMapKey(crowdId: string, rowKey: string, colKey: string): string {
  return `${crowdId}|${rowKey}::${colKey}`
}

function metricOf(series: IPortraitDimensionResult['series'][number] | undefined, key: string): IPortraitMetricValue {
  const found = series?.values?.[key]
  return found || { count: 0, ratio: 0, tgi: null }
}

function toRowMetric(m: IPortraitMetricValue | undefined): IPortraitMetricValue {
  if (!m) return { count: 0, ratio: 0, tgi: null }
  return {
    count: m.count,
    ratio: m.ratio,
    ...(m.crowdRatio !== undefined ? { crowdRatio: m.crowdRatio } : {}),
    tgi: m.tgi ?? null,
  }
}

function isFiniteTgi(tgi: number | null | undefined): tgi is number {
  return typeof tgi === 'number' && Number.isFinite(tgi)
}

function compareBucketItems(
  a: IPortraitBucketDef,
  b: IPortraitBucketDef,
  sortRule: PortraitSortRule,
  targetMetricOf: (key: string) => IPortraitMetricValue,
  isCross: boolean,
): number {
  if (sortRule === 'LABEL_ASC') {
    const cmp = a.label < b.label ? -1 : a.label > b.label ? 1 : 0
    return cmp !== 0 ? cmp : a.sortOrder - b.sortOrder
  }
  if (sortRule === 'DEFAULT') {
    if (isCross) {
      const countDiff = targetMetricOf(b.key).count - targetMetricOf(a.key).count
      return countDiff !== 0 ? countDiff : a.sortOrder - b.sortOrder
    }
    const diff = a.sortOrder - b.sortOrder
    return diff !== 0 ? diff : a.key.localeCompare(b.key)
  }
  if (sortRule === 'RATIO_DESC' || sortRule === 'RATIO_ASC') {
    const ra = targetMetricOf(a.key).ratio
    const rb = targetMetricOf(b.key).ratio
    const diff = sortRule === 'RATIO_DESC' ? rb - ra : ra - rb
    return diff !== 0 ? diff : a.sortOrder - b.sortOrder
  }
  if (sortRule === 'COUNT_DESC') {
    const diff = targetMetricOf(b.key).count - targetMetricOf(a.key).count
    return diff !== 0 ? diff : a.sortOrder - b.sortOrder
  }
  const ta = targetMetricOf(a.key).tgi
  const tb = targetMetricOf(b.key).tgi
  const validA = isFiniteTgi(ta)
  const validB = isFiniteTgi(tb)
  if (!validA && !validB) {
    const countDiff = targetMetricOf(b.key).count - targetMetricOf(a.key).count
    return countDiff !== 0 ? countDiff : a.sortOrder - b.sortOrder
  }
  if (!validA) return 1
  if (!validB) return -1
  const tgiDiff = sortRule === 'TGI_DESC' ? tb - ta : ta - tb
  if (tgiDiff !== 0) return tgiDiff
  const countDiff = targetMetricOf(b.key).count - targetMetricOf(a.key).count
  return countDiff !== 0 ? countDiff : a.sortOrder - b.sortOrder
}

export function selectCardViewModel(
  result: IPortraitDimensionResult,
  display: IPortraitCardDisplayConfig,
): ICardViewModel {
  const viewMode = display?.viewMode || 'INDEPENDENT'
  let effectiveChartType: PortraitChartType = display?.chartType || (result.kind === 'CROSS' ? 'HEATMAP' : 'COLUMN')
  let fallbackApplied = false
  if (viewMode === 'MERGED' && (effectiveChartType === 'HEATMAP' || effectiveChartType === 'DONUT' || effectiveChartType === 'PIE')) {
    effectiveChartType = 'COLUMN'
    fallbackApplied = true
  }

  const series = Array.isArray(result.series) ? result.series : []
  const crowds = series.map(s => ({ crowdId: s.crowdId, name: s.name, role: s.role }))
  const sortRule = display?.sortRule || 'DEFAULT'
  const topN = clampTopN(display?.topN)
  const targetSeries = series.find(s => s.role === 'TARGET') || series[0]
  const baseline = result.baselineSummary
  const baselineDenominator = baseline?.denominator || 0

  let rows: ISelectedBucketRow[] = []
  let crossMatrix: ICardViewModel['crossMatrix']

  if (result.kind === 'CROSS') {
    const rowBuckets = result.rowBuckets || []
    const columnBuckets = result.columnBuckets || []
    const cells: Record<string, IPortraitMetricValue> = {}
    for (const s of series) {
      for (const r of rowBuckets) {
        for (const c of columnBuckets) {
          const cellKey = `${r.key}::${c.key}`
          const m = s.cellValues?.[cellKey]
          cells[buildCrossCellMapKey(s.crowdId, r.key, c.key)] = {
            count: m?.count ?? 0,
            ratio: m?.ratio ?? 0,
            tgi: m?.tgi ?? null,
          }
        }
      }
    }
    crossMatrix = { rows: rowBuckets.slice(), columns: columnBuckets.slice(), cells }

    let seq = 0
    const combos: ISelectedBucketRow[] = []
    for (const r of rowBuckets) {
      for (const c of columnBuckets) {
        const cellKey = `${r.key}::${c.key}`
        const metrics: Record<string, IPortraitMetricValue> = {}
        for (const s of series) {
          metrics[s.crowdId] = toRowMetric(s.cellValues?.[cellKey])
        }
        const bm = baseline?.cellValues?.[cellKey]
        combos.push({
          bucket: {
            key: cellKey,
            label: `${r.label} × ${c.label}`,
            kind: 'VALUE',
            sortOrder: seq,
          },
          isSyntheticOther: false,
          metrics,
          ...(bm ? { baselineMetric: { count: bm.count, ratio: bm.ratio } } : {}),
        })
        seq += 1
      }
    }
    combos.sort((a, b) => compareBucketItems(
      a.bucket,
      b.bucket,
      sortRule,
      key => (targetSeries ? metricOf({ ...targetSeries, values: targetSeries.cellValues || {} }, key) : { count: 0, ratio: 0, tgi: null }),
      true,
    ))
    rows = combos.slice(0, topN)
  } else {
    const buckets = (result.buckets || []).slice()
    buckets.sort((a, b) => compareBucketItems(
      a,
      b,
      sortRule,
      key => (targetSeries ? metricOf(targetSeries, key) : { count: 0, ratio: 0, tgi: null }),
      false,
    ))
    const selected = buckets.slice(0, topN)
    rows = selected.map(bucket => {
      const metrics: Record<string, IPortraitMetricValue> = {}
      for (const s of series) {
        metrics[s.crowdId] = toRowMetric(metricOf(s, bucket.key))
      }
      const bm = baseline ? baseline.values?.[bucket.key] : undefined
      return {
        bucket,
        isSyntheticOther: false,
        metrics,
        ...(baseline
          ? { baselineMetric: bm ? { count: bm.count, ratio: bm.ratio } : { count: 0, ratio: 0 } }
          : {}),
      }
    })

    if (!result.ratiosMayExceedTotal && series.length > 0) {
      const residualCounts: Record<string, number> = {}
      let anyPositiveResidual = false
      for (const s of series) {
        const used = selected.reduce((sum, b) => sum + metricOf(s, b.key).count, 0)
        const resCount = Math.max(0, s.denominator - used)
        residualCounts[s.crowdId] = resCount
        if (resCount > 0) anyPositiveResidual = true
      }
      const baseUsed = baseline
        ? selected.reduce((sum, b) => sum + (baseline.values?.[b.key]?.count || 0), 0)
        : 0
      const baseResCount = baseline ? Math.max(0, baselineDenominator - baseUsed) : 0
      const baseResRatio = baseline && baselineDenominator > 0 ? baseResCount / baselineDenominator : undefined

      if (anyPositiveResidual) {
        const otherBucket: IPortraitBucketDef = {
          key: TOP_N_OTHER_KEY,
          label: '其余分组',
          kind: 'OTHER',
          sortOrder: 999999,
        }
        const metrics: Record<string, IPortraitMetricValue> = {}
        for (const s of series) {
          const resCount = residualCounts[s.crowdId]
          const ratio = s.denominator > 0 ? resCount / s.denominator : 0
          metrics[s.crowdId] = {
            count: resCount,
            ratio,
            tgi: computeTgiValue(ratio, baseResRatio),
          }
        }
        rows.push({
          bucket: otherBucket,
          isSyntheticOther: true,
          metrics,
          ...(baseline
            ? {
              baselineMetric: {
                count: baseResCount,
                ratio: baselineDenominator > 0 ? baseResCount / baselineDenominator : 0,
              },
            }
            : {}),
        })
      }
    }
  }

  return {
    dimensionId: result.dimensionId,
    kind: result.kind,
    title: result.title,
    effectiveChartType,
    fallbackApplied,
    viewMode,
    ratioBaseLabel: result.ratioBaseLabel || '',
    ratiosMayExceedTotal: Boolean(result.ratiosMayExceedTotal),
    crowds,
    buckets: rows.map(r => r.bucket),
    rows,
    ...(crossMatrix ? { crossMatrix } : {}),
  }
}

function buildTgiVisualMap(values: Array<number | null>) {
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  let dev = 0
  for (const v of valid) {
    dev = Math.max(dev, Math.abs(v - 100))
  }
  const half = Math.max(50, dev)
  return {
    min: Math.max(0, 100 - half),
    max: 100 + half,
    calculable: true,
    orient: 'horizontal' as const,
    left: 'center',
    bottom: 0,
    inRange: { color: ['#3d7bff', '#ffffff', '#ff6b6b'] },
  }
}

export function buildPortraitChartOption(
  viewModel: ICardViewModel,
  opts: { showTgi?: boolean; metricMode?: 'RATIO' | 'TGI'; onlyCrowdId?: string } = {},
): EChartsOption | null {
  const chartType = viewModel.effectiveChartType
  if (chartType === 'TABLE') return null

  const useTgi = opts.metricMode === 'TGI' && opts.showTgi !== false
  let targetCrowds = opts.onlyCrowdId
    ? viewModel.crowds.filter(c => c.crowdId === opts.onlyCrowdId)
    : viewModel.crowds
  if (opts.onlyCrowdId && targetCrowds.length === 0) return null
  if (targetCrowds.length === 0) {
    const fallbackIds = Object.keys(viewModel.rows[0]?.metrics || {})
    targetCrowds = fallbackIds.map(crowdId => ({ crowdId, name: crowdId, role: 'TARGET' as const }))
  }

  const ratioFormatter = (v: number) => `${Number((v * 100).toFixed(2))}%`
  const valOf = (m: IPortraitMetricValue | undefined): number | null => {
    if (useTgi) {
      return m && m.tgi !== null && m.tgi !== undefined && Number.isFinite(m.tgi) ? m.tgi : null
    }
    return m ? m.ratio : 0
  }

  const axisTooltip = {
    trigger: 'axis' as const,
    valueFormatter: (v: any) => (typeof v === 'number' ? (useTgi ? Number(v).toFixed(2) : `${(v * 100).toFixed(2)}%`) : '-'),
  }
  const labels = viewModel.rows.map(r => r.bucket.label)

  if (chartType === 'DONUT' || chartType === 'PIE') {
    const crowd = targetCrowds[0]
    if (!crowd) return null
    return {
      tooltip: {
        trigger: 'item',
        formatter: (p: any) => {
          const dataItem = p?.data || {}
          const rowMetric = typeof p?.dataIndex === 'number' ? viewModel.rows[p.dataIndex]?.metrics?.[crowd.crowdId] : undefined
          const ratioVal = typeof p?.value === 'number' ? p.value : (typeof rowMetric?.ratio === 'number' ? rowMetric.ratio : 0)
          const tgiVal = dataItem.tgi !== undefined ? dataItem.tgi : rowMetric?.tgi
          const tgiLine = opts.showTgi && typeof tgiVal === 'number' && Number.isFinite(tgiVal)
            ? `<br/>TGI：${formatTgi(tgiVal)}`
            : ''
          return `${p?.name ?? ''}<br/>占比：${formatPercent(ratioVal)}${tgiLine}`
        },
      },
      legend: { show: true, type: 'scroll' },
      series: [{
        type: 'pie',
        name: crowd.name,
        radius: chartType === 'DONUT' ? ['45%', '70%'] : '70%',
        data: viewModel.rows.map(r => ({
          name: r.bucket.label,
          value: r.metrics[crowd.crowdId]?.ratio ?? 0,
          ...((useTgi || opts.showTgi)
            ? {
              tgi: r.metrics[crowd.crowdId]?.tgi ?? null,
              count: r.metrics[crowd.crowdId]?.count ?? 0,
            }
            : {}),
        })),
      }],
    }
  }

  if (chartType === 'HEATMAP') {
    const yLabels = targetCrowds.map(c => c.name)
    const data: Array<[number, number, number | null]> = []
    targetCrowds.forEach((crowd, yIndex) => {
      viewModel.rows.forEach((row, xIndex) => {
        data.push([xIndex, yIndex, valOf(row.metrics[crowd.crowdId])])
      })
    })
    const visualMap = useTgi
      ? buildTgiVisualMap(data.map(d => d[2]))
      : (() => {
        const maxRatio = data.reduce((max, d) => (typeof d[2] === 'number' ? Math.max(max, d[2]) : max), 0)
        return {
          min: 0,
          max: maxRatio > 0 ? maxRatio : 1,
          calculable: true,
          orient: 'horizontal' as const,
          left: 'center',
          bottom: 0,
        }
      })()
    return {
      tooltip: {
        position: 'top',
        formatter: (p: any) => {
          const v = Array.isArray(p?.value) ? p.value[2] : null
          if (typeof v !== 'number' || !Number.isFinite(v)) return '-'
          return useTgi ? Number(v).toFixed(2) : `${(v * 100).toFixed(2)}%`
        },
      },
      xAxis: { type: 'category', data: labels },
      yAxis: { type: 'category', data: yLabels },
      series: [{ type: 'heatmap', data }],
      visualMap,
    }
  }

  if (chartType === 'BAR') {
    const series = targetCrowds.map(c => ({
      name: c.name,
      type: 'bar' as const,
      data: viewModel.rows.map(r => valOf(r.metrics[c.crowdId])),
      ...(useTgi ? { markLine: { silent: true, symbol: 'none', data: [{ xAxis: 100 }] } } : {}),
    }))
    return {
      tooltip: axisTooltip,
      xAxis: { type: 'value', ...(useTgi ? {} : { axisLabel: { formatter: ratioFormatter } }) },
      yAxis: { type: 'category', data: labels },
      legend: series.length > 1 ? { show: true } : { show: false },
      series,
    }
  }

  const series = targetCrowds.map(c => ({
    name: c.name,
    type: 'bar' as const,
    data: viewModel.rows.map(r => valOf(r.metrics[c.crowdId])),
    ...(useTgi ? { markLine: { silent: true, symbol: 'none', data: [{ yAxis: 100 }] } } : {}),
  }))
  return {
    tooltip: axisTooltip,
    xAxis: {
      type: 'category',
      data: labels,
      axisLabel: { interval: 0, rotate: labels.some(l => String(l).length > 6) ? 30 : 0 },
    },
    yAxis: { type: 'value', ...(useTgi ? {} : { axisLabel: { formatter: ratioFormatter } }) },
    legend: series.length > 1 ? { show: true } : { show: false },
    series,
  }
}

export function buildCrossHeatmapOption(input: {
  rows: string[]
  columns: string[]
  data: Array<[number, number, number | null]>
  metricMode?: 'RATIO' | 'TGI'
}): EChartsOption {
  const useTgi = input.metricMode === 'TGI'
  const visualMap = useTgi
    ? buildTgiVisualMap(input.data.map(d => d[2]))
    : (() => {
      const maxValue = input.data.reduce((max, d) => (typeof d[2] === 'number' && Number.isFinite(d[2]) ? Math.max(max, d[2]) : max), 0)
      return {
        min: 0,
        max: maxValue > 0 ? maxValue : 1,
        calculable: true,
        orient: 'horizontal' as const,
        left: 'center',
        bottom: 0,
      }
    })()
  return {
    tooltip: { position: 'top' },
    xAxis: { type: 'category', data: input.columns },
    yAxis: { type: 'category', data: input.rows },
    series: [{ type: 'heatmap', data: input.data }],
    visualMap,
  }
}

export function canAddFeatureForBucket(input: {
  dimension: PortraitDimensionConfig
  bucket?: IPortraitBucketDef
  rowBucket?: IPortraitBucketDef
  columnBucket?: IPortraitBucketDef
}): { allowed: boolean; reason?: string } {
  const { dimension, bucket } = input
  if (dimension.kind === 'CROSS') {
    if (!input.rowBucket || !input.columnBucket) {
      return { allowed: false, reason: '缺少交叉分组信息' }
    }
    if (
      input.rowBucket.kind === 'UNKNOWN'
      || input.rowBucket.kind === 'OTHER'
      || input.columnBucket.kind === 'UNKNOWN'
      || input.columnBucket.kind === 'OTHER'
    ) {
      return { allowed: false, reason: '“未知”或“其他”分组不支持添加至特征组合' }
    }
    if (dimension.rowProperty.propertyName === 'user_id' || dimension.columnProperty.propertyName === 'user_id') {
      return { allowed: false, reason: 'user_id 不支持一键圈选' }
    }
    return { allowed: true }
  }

  if (!bucket) return { allowed: false, reason: '缺少分组信息' }
  if (bucket.kind === 'UNKNOWN' || bucket.kind === 'OTHER') {
    return { allowed: false, reason: '“未知”或“其他”分组不支持添加至特征组合' }
  }

  if (dimension.kind === 'PROPERTY') {
    if (dimension.propertyName === 'user_id') {
      return { allowed: false, reason: 'user_id 不支持一键圈选' }
    }
    if (bucket.kind === 'RANGE') {
      if (!bucket.range || (bucket.range.min === null && bucket.range.max === null)) {
        return { allowed: false, reason: '全量区间不支持单独圈选' }
      }
      return { allowed: true }
    }
    if (bucket.kind === 'VALUE') return { allowed: true }
    return { allowed: false, reason: '该属性分组不支持添加至特征组合' }
  }

  if (dimension.behaviorMode === 'BEHAVIOR_METRIC') {
    if (dimension.metric === 'COUNT') {
      if (bucket.kind === 'VALUE' && bucket.key.startsWith('n_') && Number.isFinite(Number(bucket.key.slice(2)))) {
        return { allowed: true }
      }
      if (bucket.kind === 'RANGE' && hasRangeBoundary(bucket.range)) {
        return { allowed: true }
      }
      return { allowed: false, reason: '触发次数（COUNT）仅支持数值桶或有边界的次数区间一键圈选' }
    }
    if (dimension.metric === 'SUM') {
      if (bucket.kind === 'VALUE' && bucket.key.startsWith('n_')) {
        const v = Number(bucket.key.slice(2))
        if (Number.isFinite(v) && v > 0) return { allowed: true }
      }
      if (bucket.kind === 'RANGE' && bucket.range) {
        const min = bucket.range.min ?? null
        const max = bucket.range.max ?? null
        if (min !== null && Number.isFinite(min) && min > 0 && (max === null || max > min)) {
          return { allowed: true }
        }
      }
      return { allowed: false, reason: '累计值（SUM）仅支持正数值或正数下界区间一键圈选' }
    }
    return { allowed: false, reason: '该行为指标不支持一键圈选' }
  }

  if (dimension.behaviorMode === 'EVENT_PROPERTY') {
    if (dimension.valueMode !== 'REACH') {
      return { allowed: false, reason: '首次/末次事件属性暂不支持一键圈选，可改用触达人数模式' }
    }
    if (bucket.kind === 'VALUE' && ['s_', 'n_', 'b_', 'd_'].some(prefix => bucket.key.startsWith(prefix))) {
      return { allowed: true }
    }
    if (bucket.kind === 'RANGE' && hasRangeBoundary(bucket.range)) {
      return { allowed: true }
    }
    return { allowed: false, reason: '该触达属性分组不支持一键圈选' }
  }

  return { allowed: false, reason: '该分组不支持添加至特征组合' }
}

function inferPropertyTypeFromKey(key: string): MetaPropertyType {
  if (key.startsWith('s_')) return MetaPropertyType.STRING
  if (key.startsWith('n_') || key.startsWith('r_')) return MetaPropertyType.NUMBER
  if (key.startsWith('b_')) return MetaPropertyType.BOOLEAN
  if (key.startsWith('d_')) return MetaPropertyType.DATE
  return MetaPropertyType.STRING
}

function bucketToUserFilters(
  propertyName: string,
  propertyType: MetaPropertyType,
  bucket: IPortraitBucketDef,
  dateGranularity: UserPropertyDateGranularity = 'NONE',
): IAttributionAnalysisFilter[] {
  if (bucket.kind === 'RANGE' && bucket.range) {
    const filters: IAttributionAnalysisFilter[] = []
    const min = bucket.range.min ?? null
    const max = bucket.range.max ?? null
    if (min !== null) {
      filters.push({ propertyName, propertyType, compareType: 'GREATER_THAN_OR_EQUAL', propertyValue: min })
    }
    if (max !== null) {
      filters.push({ propertyName, propertyType, compareType: 'LESS_THAN', propertyValue: max })
    }
    return filters
  }

  const key = bucket.key
  if (key.startsWith('b_') || (propertyType === MetaPropertyType.BOOLEAN && !key.startsWith('s_') && !key.startsWith('n_') && !key.startsWith('d_'))) {
    return [{
      propertyName,
      propertyType: MetaPropertyType.BOOLEAN,
      compareType: 'EQUAL',
      propertyValue: key === 'b_1' ? 1 : 0,
    }]
  }
  if (propertyType === MetaPropertyType.DATE || key.startsWith('d_')) {
    const raw = key.startsWith('d_') ? key.slice(2) : bucket.label
    if (dateGranularity === 'DAY') {
      return [{ propertyName, propertyType: MetaPropertyType.DATE, compareType: 'RANGE', propertyValue: [raw, raw] }]
    }
    if (dateGranularity === 'WEEK') {
      return [{ propertyName, propertyType: MetaPropertyType.DATE, compareType: 'RANGE', propertyValue: [raw, addCalendarDays(raw, 6)] }]
    }
    if (dateGranularity === 'MONTH') {
      const ym = raw.slice(0, 7)
      const start = `${ym}-01`
      const [y, m] = ym.split('-').map(Number)
      const nextFirst = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)
      const end = addCalendarDays(nextFirst, -1)
      return [{ propertyName, propertyType: MetaPropertyType.DATE, compareType: 'RANGE', propertyValue: [start, end] }]
    }
    if (dateGranularity === 'YEAR') {
      const year = raw.slice(0, 4)
      return [{ propertyName, propertyType: MetaPropertyType.DATE, compareType: 'RANGE', propertyValue: [`${year}-01-01`, `${year}-12-31`] }]
    }
    return [{ propertyName, propertyType: MetaPropertyType.DATE, compareType: 'EQUAL', propertyValue: raw }]
  }
  if (propertyType === MetaPropertyType.NUMBER || propertyType === MetaPropertyType.FLOAT || key.startsWith('n_')) {
    const numValue = key.startsWith('n_') ? Number(key.slice(2)) : Number(bucket.label)
    return [{ propertyName, propertyType, compareType: 'EQUAL', propertyValue: numValue }]
  }
  const strValue = key.startsWith('s_') ? key.slice(2) : bucket.label
  return [{ propertyName, propertyType: MetaPropertyType.STRING, compareType: 'EQUAL', propertyValue: strValue }]
}

export function featureFromBucket(input: {
  dimension: PortraitDimensionConfig
  bucket?: IPortraitBucketDef
  rowBucket?: IPortraitBucketDef
  columnBucket?: IPortraitBucketDef
  dimensionResult: IPortraitDimensionResult
  crowdId?: string
}): IPortraitFeature {
  const check = canAddFeatureForBucket(input)
  if (!check.allowed) throw new Error(check.reason || '该分组不支持添加至特征组合')

  const { dimension, dimensionResult } = input
  const series = dimensionResult.series || []
  const targetSeries = input.crowdId
    ? series.find(s => s.crowdId === input.crowdId)
    : (series.find(s => s.role === 'TARGET') || series[0])
  if (!targetSeries) throw new Error('当前维度没有可提取特征的人群结果')

  let metric: IPortraitMetricValue | undefined
  let baseMetric: IPortraitMetricValue | undefined
  let conditions: IPortraitRuleCondition[] = []
  let bucketLabel = ''
  let titleBase = ''

  if (dimension.kind === 'CROSS') {
    const rowBucket = input.rowBucket
    const columnBucket = input.columnBucket
    if (!rowBucket || !columnBucket) throw new Error('缺少交叉分组信息')
    const cellKey = `${rowBucket.key}::${columnBucket.key}`
    metric = targetSeries.cellValues?.[cellKey]
    baseMetric = dimensionResult.baselineSummary?.cellValues?.[cellKey]
    const rowFilters = bucketToUserFilters(
      dimension.rowProperty.propertyName,
      inferPropertyTypeFromKey(rowBucket.key),
      rowBucket,
      dimension.rowProperty.dateGranularity || 'NONE',
    )
    const colFilters = bucketToUserFilters(
      dimension.columnProperty.propertyName,
      inferPropertyTypeFromKey(columnBucket.key),
      columnBucket,
      dimension.columnProperty.dateGranularity || 'NONE',
    )
    conditions = [...rowFilters, ...colFilters].map(filter => ({
      type: SegmentConditionType.PROPERTY,
      filter,
    }))
    bucketLabel = `${rowBucket.label} × ${columnBucket.label}`
    titleBase = `${dimension.rowProperty.propertyName} × ${dimension.columnProperty.propertyName}`
  } else {
    const bucket = input.bucket
    if (!bucket) throw new Error('缺少分组信息')
    metric = targetSeries.values?.[bucket.key]
    baseMetric = dimensionResult.baselineSummary?.values?.[bucket.key]
    bucketLabel = bucket.label

    if (dimension.kind === 'PROPERTY') {
      const filters = bucketToUserFilters(
        dimension.propertyName,
        dimension.propertyType,
        bucket,
        dimension.dateGranularity || 'NONE',
      )
      conditions = filters.map(filter => ({ type: SegmentConditionType.PROPERTY, filter }))
      titleBase = dimension.propertyName
    } else {
      titleBase = dimension.eventName
      if (dimension.behaviorMode === 'BEHAVIOR_METRIC') {
        const isSum = dimension.metric === 'SUM'
        const base = {
          type: SegmentConditionType.BEHAVIOR as const,
          eventName: dimension.eventName,
          ...(dimension.filters?.length ? { filters: dimension.filters.map(f => ({ ...f })) } : {}),
          timeRange: [dimension.timeRange[0], dimension.timeRange[1]] as [string, string],
          aggregator: isSum ? BehaviorAggregator.SUM : BehaviorAggregator.COUNT,
          ...(isSum ? { metricPropertyName: dimension.metricPropertyName } : {}),
        }
        if (bucket.kind === 'VALUE') {
          conditions = [{
            ...base,
            compareType: AggregatorCompareType.EQ,
            compareValue: Number(bucket.key.slice(2)),
          }]
        } else {
          const rangeConds: IPortraitRuleCondition[] = []
          const min = bucket.range?.min ?? null
          const max = bucket.range?.max ?? null
          if (min !== null) {
            rangeConds.push({ ...base, compareType: AggregatorCompareType.GTE, compareValue: min })
          }
          if (max !== null) {
            rangeConds.push({ ...base, compareType: AggregatorCompareType.LT, compareValue: max })
          }
          conditions = rangeConds
        }
      } else {
        const valueFilters: IAttributionAnalysisFilter[] = []
        if (bucket.kind === 'VALUE') {
          const key = bucket.key
          if (key.startsWith('s_')) {
            valueFilters.push({ propertyName: dimension.propertyName, propertyType: MetaPropertyType.STRING, compareType: 'EQUAL', propertyValue: key.slice(2) })
          } else if (key.startsWith('n_')) {
            valueFilters.push({ propertyName: dimension.propertyName, propertyType: MetaPropertyType.NUMBER, compareType: 'EQUAL', propertyValue: Number(key.slice(2)) })
          } else if (key.startsWith('b_')) {
            valueFilters.push({ propertyName: dimension.propertyName, propertyType: MetaPropertyType.BOOLEAN, compareType: 'EQUAL', propertyValue: key === 'b_1' ? 1 : 0 })
          } else if (key.startsWith('d_')) {
            valueFilters.push({ propertyName: dimension.propertyName, propertyType: MetaPropertyType.DATE, compareType: 'EQUAL', propertyValue: key.slice(2) })
          }
        } else if (bucket.kind === 'RANGE' && bucket.range) {
          const min = bucket.range.min ?? null
          const max = bucket.range.max ?? null
          if (min !== null) {
            valueFilters.push({ propertyName: dimension.propertyName, propertyType: MetaPropertyType.FLOAT, compareType: 'GREATER_THAN_OR_EQUAL', propertyValue: min })
          }
          if (max !== null) {
            valueFilters.push({ propertyName: dimension.propertyName, propertyType: MetaPropertyType.FLOAT, compareType: 'LESS_THAN', propertyValue: max })
          }
        }
        const allFilters = [...(dimension.filters || []), ...valueFilters]
        conditions = [{
          type: SegmentConditionType.BEHAVIOR,
          eventName: dimension.eventName,
          ...(allFilters.length ? { filters: allFilters } : {}),
          aggregator: BehaviorAggregator.DID,
          timeRange: [dimension.timeRange[0], dimension.timeRange[1]],
        }]
      }
    }
  }

  if (!metric || !isFiniteTgi(metric.tgi)) {
    throw new Error('该分组缺少有效 TGI 数值，无法添加')
  }

  const dimAsOf = dimension.profileAsOf || dimensionResult.profileAsOf
  const featureKey = `f_${hashString(stableStringify(conditions))}`
  return {
    featureKey,
    dimensionId: dimension.id,
    dimensionKind: dimension.kind,
    title: `${dimension.title?.trim() || titleBase}：${bucketLabel}`,
    bucketLabel,
    ratio: metric.ratio,
    ...(baseMetric ? { baselineRatio: baseMetric.ratio } : {}),
    tgi: Number(metric.tgi.toFixed(2)),
    count: metric.count,
    conditions,
    ...(typeof dimAsOf === 'string' && dimAsOf.trim() ? { profileAsOf: dimAsOf } : {}),
  }
}

export function buildFeatureCombinationRule(features: IPortraitFeature[]): IPortraitAudienceRule {
  if (!Array.isArray(features) || features.length === 0) {
    throw new Error('请至少选择 1 个特征')
  }
  const seen = new Set<string>()
  const allConds: IPortraitRuleCondition[] = []
  for (const feature of features) {
    for (const cond of feature?.conditions || []) {
      const key = stableStringify(cond)
      if (!seen.has(key)) {
        seen.add(key)
        allConds.push(cond)
      }
    }
  }
  if (allConds.length === 0) {
    throw new Error('所选特征没有可圈选的条件')
  }
  const asOfSet = new Set(features.map(f => f.profileAsOf || ''))
  const singleAsOf = asOfSet.size === 1 ? Array.from(asOfSet)[0] : ''
  return {
    conditionGroups: [{ logic: ConditionLogic.AND, conditions: allConds }],
    ...(singleAsOf ? { profileAsOf: singleAsOf } : {}),
  }
}

export function getSignificantFeatures(
  results: IPortraitDimensionResult[],
  dimensions: PortraitDimensionConfig[],
  targetCrowdId?: string,
  opts?: { minTargetRatio?: number; minCount?: number },
): ISignificantFeatureItem[] {
  const minRatio = opts?.minTargetRatio ?? 0.001
  const minCount = opts?.minCount ?? 10
  const items: ISignificantFeatureItem[] = []
  const dimList = Array.isArray(dimensions) ? dimensions : []

  for (const r of results || []) {
    if (!r || r.error || r.kind === 'CROSS' || !r.buckets?.length) continue
    const dimension = dimList.find(d => d.id === r.dimensionId)
    if (!dimension) continue
    const series = r.series || []
    const targetSeries = targetCrowdId
      ? series.find(s => s.crowdId === targetCrowdId)
      : (series.find(s => s.role === 'TARGET') || series[0])
    if (!targetSeries) continue

    for (const bucket of r.buckets) {
      if (bucket.kind !== 'VALUE' && bucket.kind !== 'RANGE') continue
      const m = targetSeries.values?.[bucket.key]
      if (!m || !isFiniteTgi(m.tgi)) continue
      if (!(m.ratio >= minRatio && m.count >= minCount)) continue
      const canAddInfo = canAddFeatureForBucket({ dimension, bucket })
      const baseRatio = r.baselineSummary?.values?.[bucket.key]?.ratio
      items.push({
        featureKey: `sf_${hashString(stableStringify({ d: r.dimensionId, k: bucket.key }))}`,
        dimension,
        dimensionResult: r,
        bucket,
        title: `${r.title} = ${bucket.label}`,
        ratio: m.ratio,
        ...(baseRatio !== undefined ? { baselineRatio: baseRatio } : {}),
        tgi: m.tgi,
        count: m.count,
        canAdd: canAddInfo.allowed,
        ...(canAddInfo.reason ? { addDisabledReason: canAddInfo.reason } : {}),
      })
    }
  }

  items.sort((a, b) => {
    if (b.tgi !== a.tgi) return b.tgi - a.tgi
    if (b.count !== a.count) return b.count - a.count
    return a.title < b.title ? -1 : a.title > b.title ? 1 : 0
  })
  return items
}

export function computeScatterQuadrantLines(items: Array<{ ratio: number }>): { xMeanRatio: number; tgiLine: number } {
  return {
    xMeanRatio: items.length ? items.reduce((sum, item) => sum + item.ratio, 0) / items.length : 0,
    tgiLine: 100,
  }
}

export function moveDimensionInList(
  list: PortraitDimensionConfig[],
  dimensionId: string,
  direction: 'UP' | 'DOWN',
): PortraitDimensionConfig[] {
  const next = [...(list || [])]
  const index = next.findIndex(d => d.id === dimensionId)
  if (index === -1) return next
  if (direction === 'UP' && index > 0) {
    const prev = next[index - 1]
    next[index - 1] = next[index]
    next[index] = prev
  } else if (direction === 'DOWN' && index < next.length - 1) {
    const nextItem = next[index + 1]
    next[index + 1] = next[index]
    next[index] = nextItem
  }
  return next
}

export function upsertFeatureList(list: IPortraitFeature[], feature: IPortraitFeature): IPortraitFeature[] {
  const current = Array.isArray(list) ? list : []
  const index = current.findIndex(item => item.featureKey === feature.featureKey)
  if (index === -1) return [...current, feature]
  const next = current.slice()
  next[index] = feature
  return next
}

function dimensionKindLimitError(kind: 'PROPERTY' | 'CROSS' | 'BEHAVIOR'): string {
  if (kind === 'PROPERTY') return `用户属性画像最多支持 ${MAX_PORTRAIT_PROPERTY_DIMENSIONS} 个`
  if (kind === 'CROSS') return `交叉分析最多支持 ${MAX_PORTRAIT_CROSS_DIMENSIONS} 个`
  return `行为画像最多支持 ${MAX_PORTRAIT_BEHAVIOR_DIMENSIONS} 个`
}

export function mergeTemplateDimensions(
  current: PortraitDimensionConfig[],
  incoming: PortraitDimensionConfig[],
  mode: 'ADD' | 'REPLACE',
): { dimensions: PortraitDimensionConfig[]; error?: string } {
  const currentList = Array.isArray(current) ? current : []
  const incomingList = Array.isArray(incoming) ? incoming : []
  const normalizedIncoming: PortraitDimensionConfig[] = incomingList.map((d, index) => ({
    ...d,
    id: typeof d.id === 'string' && d.id ? d.id : `${String(d.kind || 'dim').toLowerCase()}_${index}`,
    display: { ...createDefaultDisplay(d.kind), ...(d.display || {}) },
  }))

  if (mode === 'REPLACE') {
    return { dimensions: normalizedIncoming }
  }

  const currentPropertyNames = new Set(
    currentList.filter(d => d.kind === 'PROPERTY').map(d => d.propertyName),
  )
  for (const dim of normalizedIncoming) {
    if (dim.kind !== 'PROPERTY') continue
    if (currentPropertyNames.has(dim.propertyName)) {
      return {
        dimensions: [...currentList],
        error: `画像模版包含已添加的属性：${dim.propertyName}`,
      }
    }
    currentPropertyNames.add(dim.propertyName)
  }

  const merged = [...currentList, ...normalizedIncoming]
  const propertyCount = merged.filter(d => d.kind === 'PROPERTY').length
  const crossCount = merged.filter(d => d.kind === 'CROSS').length
  const behaviorCount = merged.filter(d => d.kind === 'BEHAVIOR').length
  if (propertyCount > MAX_PORTRAIT_PROPERTY_DIMENSIONS) {
    return { dimensions: [...currentList], error: dimensionKindLimitError('PROPERTY') }
  }
  if (crossCount > MAX_PORTRAIT_CROSS_DIMENSIONS) {
    return { dimensions: [...currentList], error: dimensionKindLimitError('CROSS') }
  }
  if (behaviorCount > MAX_PORTRAIT_BEHAVIOR_DIMENSIONS) {
    return { dimensions: [...currentList], error: dimensionKindLimitError('BEHAVIOR') }
  }

  const usedIds = new Set(currentList.map(d => d.id))
  const mergedWithUniqueIds = normalizedIncoming.map(item => {
    let id = item.id
    if (usedIds.has(id)) {
      id = `${item.id}__tpl`
      while (usedIds.has(id)) {
        id = `${id}_`
      }
    }
    usedIds.add(id)
    return id === item.id ? item : { ...item, id }
  })

  return { dimensions: [...currentList, ...mergedWithUniqueIds] }
}

export function requestToDraft(request: IPortraitQueryReq): IPortraitDraft {
  const sourceToDraft = (source: PortraitAudienceSource, localId: string, name: string): IPortraitAudienceDraft => {
    if (source?.type === 'SEGMENT') {
      return {
        localId,
        name,
        source: 'SEGMENT',
        segmentId: source.segmentId,
        rule: createEmptyRule(),
      }
    }
    return {
      localId,
      name,
      source: 'RULE',
      rule: normalizeAudienceRule(source?.rule || createEmptyRule()),
    }
  }

  const dimensions = (request.dimensions || []).map(d => ({
    ...d,
    display: { ...createDefaultDisplay(d.kind), ...(d.display || {}) },
  }))

  return {
    ...(typeof request.appId === 'string' && request.appId.trim() ? { appId: request.appId.trim() } : {}),
    sampleRate: request.sampleRate ?? 1,
    ...(typeof request.profileAsOf === 'string' && request.profileAsOf.trim() ? { profileAsOf: request.profileAsOf } : {}),
    enableTgi: Boolean(request.enableTgi),
    tgiBaseline: normalizeTgiBaseline(request.tgiBaseline),
    target: sourceToDraft(request.target, 'target-audience', '目标人群'),
    comparisons: (request.comparisons || []).map((src, index) => sourceToDraft(src, `comparison-${index}`, `对比人群${index + 1}`)),
    dimensions: dimensions as PortraitDimensionConfig[],
  }
}

export function parseStoredPortraitDraft(raw: string | null): IPortraitDraft | null {
  if (!raw || typeof raw !== 'string') return null
  let parsed: any
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  if (!parsed.target || typeof parsed.target !== 'object' || Array.isArray(parsed.target)) return null
  if (!Array.isArray(parsed.comparisons) || !Array.isArray(parsed.dimensions)) return null
  return {
    ...createInitialPortraitDraft(),
    ...parsed,
    comparisons: parsed.comparisons,
    dimensions: parsed.dimensions,
    target: parsed.target,
  }
}

export function parseIncomingAudience(raw: string | null): { name?: string; rule: IPortraitAudienceRule } | null {
  if (!raw || typeof raw !== 'string') return null
  let obj: any
  try {
    obj = JSON.parse(raw)
  } catch {
    return null
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null
  if (!obj.rule || typeof obj.rule !== 'object' || !Array.isArray(obj.rule.conditionGroups)) return null
  return {
    ...(typeof obj.name === 'string' && obj.name.trim() ? { name: obj.name.trim() } : {}),
    rule: normalizeAudienceRule(obj.rule),
  }
}

export function patchDimensionDisplayInList(
  list: PortraitDimensionConfig[],
  dimensionId: string,
  patch: Partial<IPortraitCardDisplayConfig>,
): PortraitDimensionConfig[] {
  return (list || []).map(item => (
    item.id === dimensionId
      ? { ...item, display: { ...item.display, ...patch } }
      : item
  ))
}

export function patchAllDimensionViewModeInList(
  list: PortraitDimensionConfig[],
  viewMode: PortraitViewMode,
): PortraitDimensionConfig[] {
  return (list || []).map(item => ({
    ...item,
    display: { ...item.display, viewMode },
  }))
}

export function appendCustomBucket(
  buckets: IUserPropertyNumericBucket[],
  maxBuckets = MAX_PORTRAIT_NUMERIC_BUCKETS,
): IUserPropertyNumericBucket[] {
  const list = Array.isArray(buckets) && buckets.length > 0 ? buckets : [{ min: null, max: null }]
  if (list.length >= maxBuckets) return list.map(b => ({ ...b }))
  const last = list[list.length - 1]
  if (last && (last.max === null || last.max === undefined)) {
    const baseMin = typeof last.min === 'number' && Number.isFinite(last.min) ? last.min : 0
    const nextMin = baseMin + 100
    return [
      ...list.slice(0, -1).map(b => ({ ...b })),
      { ...last, max: nextMin },
      { min: nextMin, max: null },
    ]
  }
  return [...list.map(b => ({ ...b })), { min: last.max, max: null }]
}

export function updateSearchReportId(search: string, reportId?: string): string {
  const params = new URLSearchParams(search || '')
  if (typeof reportId === 'string' && reportId.trim()) {
    params.set('reportId', reportId.trim())
  } else {
    params.delete('reportId')
  }
  const str = params.toString()
  return str ? `?${str}` : ''
}
