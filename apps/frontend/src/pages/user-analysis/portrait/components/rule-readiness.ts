import {
  AggregatorCompareType,
  BehaviorAggregator,
  ConditionLogic,
  SegmentConditionType,
} from '@probe-x/shared-types/src'
import type { IAttributionAnalysisFilter, IPortraitAudienceRule } from '@probe-x/shared-types/src'

const MAX_RULE_GROUPS = 20
const VALID_COMPARATORS = new Set<string>(Object.values(AggregatorCompareType))
const VALID_AGGREGATORS = new Set<string>(Object.values(BehaviorAggregator))

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function isDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function hasReadyFilterValue(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length > 0 && value.every(item => hasReadyFilterValue(item))
  }
  if (value === null || value === undefined) return false
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value === 'boolean') return true
  return String(value).trim().length > 0
}

function filterValueComplete(filter: Pick<IAttributionAnalysisFilter, 'propertyValue' | 'compareType'>): boolean {
  if (!hasReadyFilterValue(filter.propertyValue)) return false
  if (filter.compareType === 'RANGE') {
    return Array.isArray(filter.propertyValue) && filter.propertyValue.length === 2
  }
  return true
}

function filterPropNameMissing(filter: IAttributionAnalysisFilter | undefined): boolean {
  if (!filter || typeof filter !== 'object' || Array.isArray(filter)) return true
  return typeof filter.propertyName !== 'string' || !filter.propertyName.trim()
}

export function getRuleReadinessError(rule: IPortraitAudienceRule | undefined | null): string | null {
  if (!rule || typeof rule !== 'object' || !Array.isArray(rule.conditionGroups) || rule.conditionGroups.length === 0) {
    return '请先添加至少一个圈人条件组'
  }
  if (rule.conditionGroups.length > MAX_RULE_GROUPS) {
    return `条件组数量不能超过 ${MAX_RULE_GROUPS} 个`
  }

  for (let i = 0; i < rule.conditionGroups.length; i++) {
    const group = rule.conditionGroups[i]
    if (!group || typeof group !== 'object' || !Array.isArray(group.conditions) || group.conditions.length === 0) {
      return `第 ${i + 1} 个条件组为空，请添加条件或删除该组`
    }
    if (group.logic !== ConditionLogic.AND && group.logic !== ConditionLogic.OR) {
      return '条件组逻辑关系不正确'
    }

    for (const cond of group.conditions) {
      if (!cond || typeof cond !== 'object') {
        return `条件组 ${i + 1} 存在无效的筛选条件`
      }
      if (cond.type === SegmentConditionType.PROPERTY) {
        if (filterPropNameMissing(cond.filter)) {
          return `条件组 ${i + 1} 存在未选择属性的筛选条件`
        }
        if (!filterValueComplete(cond.filter)) {
          if (cond.filter.compareType === 'RANGE') {
            return `条件组 ${i + 1} 的「${cond.filter.propertyName}」区间筛选值不完整（需填写起止两个有效值）`
          }
          return `条件组 ${i + 1} 的「${cond.filter.propertyName}」筛选值未填写完整`
        }
        continue
      }

      if (cond.type === SegmentConditionType.BEHAVIOR) {
        if (typeof cond.eventName !== 'string' || !cond.eventName.trim()) {
          return `条件组 ${i + 1} 存在未选择事件的行为条件`
        }
        const tr = cond.timeRange
        if (
          !Array.isArray(tr)
          || tr.length !== 2
          || !isDateOnly(tr[0])
          || !isDateOnly(tr[1])
          || tr[0] > tr[1]
        ) {
          return `条件组 ${i + 1} 的行为时间范围不完整`
        }
        if (!VALID_AGGREGATORS.has(cond.aggregator)) {
          return '不支持的行为聚合方式'
        }
        const hasValidComparator = typeof cond.compareType === 'string' && VALID_COMPARATORS.has(cond.compareType)
        if (cond.aggregator === BehaviorAggregator.COUNT) {
          if (
            !hasValidComparator
            || typeof cond.compareValue !== 'number'
            || !Number.isInteger(cond.compareValue)
            || cond.compareValue < 0
          ) {
            return `条件组 ${i + 1} 的次数（COUNT）比较条件不完整（需选择比较方式并填写大于等于 0 的整数）`
          }
        }
        if (cond.aggregator === BehaviorAggregator.SUM) {
          if (
            typeof cond.metricPropertyName !== 'string'
            || !cond.metricPropertyName.trim()
            || typeof cond.compareValue !== 'number'
            || !Number.isFinite(cond.compareValue)
            || !hasValidComparator
          ) {
            return `条件组 ${i + 1} 的累计值（SUM）条件不完整（需选择数值属性、比较方式并填写有效数值）`
          }
        }
        if (cond.filters !== undefined) {
          if (!Array.isArray(cond.filters)) {
            return `条件组 ${i + 1} 的行为事件属性筛选格式不正确`
          }
          for (const f of cond.filters) {
            if (filterPropNameMissing(f) || !filterValueComplete(f)) {
              return `条件组 ${i + 1} 的行为事件属性筛选值未填写完整`
            }
          }
        }
        continue
      }

      return `条件组 ${i + 1} 存在不支持的条件类型`
    }
  }

  return null
}

export function isAudienceReadyForQuery(aud: {
  source: 'RULE' | 'SEGMENT'
  segmentId?: string
  rule?: IPortraitAudienceRule
}): boolean {
  if (!aud) return false
  if (aud.source === 'SEGMENT') {
    return typeof aud.segmentId === 'string' && Boolean(aud.segmentId.trim())
  }
  return getRuleReadinessError(aud.rule) === null
}
