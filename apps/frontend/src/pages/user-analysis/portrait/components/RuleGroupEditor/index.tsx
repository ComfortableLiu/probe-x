import React from 'react'
import { AutoComplete, Button, DatePicker, InputNumber, Radio, Select, Space, Tag } from 'antd'
import dayjs from 'dayjs'
import {
  AggregatorCompareType,
  BehaviorAggregator,
  ConditionLogic,
  MetaPropertyType,
  SegmentConditionType,
} from '@probe-x/shared-types/src'
import type {
  CompareType,
  IAttributionAnalysisFilter,
  IPortraitAudienceRule,
  IPortraitBehaviorCondition,
  IPortraitRuleCondition,
  IPortraitRuleGroup,
  IUserPropertyListItem,
} from '@probe-x/shared-types/src'
import { useModel } from '@/hooks'
import type { IPointState } from '@/store/models/point/type'
import FilterItem from '@pages/data-analysis/components/FilterSelector/components/FilterItem'
import FilterSelector from '@pages/data-analysis/components/FilterSelector'
import { AGGREGATOR_COMPARE_TEXT } from '../../constants'
import { addCalendarDays, getYesterdayDateStr } from '../../utils'
import * as styles from './styles.module.scss'

export interface IRuleGroupEditorProps {
  value: IPortraitAudienceRule
  onChange: (value: IPortraitAudienceRule) => void
  userProperties: IUserPropertyListItem[]
  compact?: boolean
}

const MAX_RULE_GROUPS = 20
const MAX_EVENT_FILTERS = 20
const { RangePicker } = DatePicker

function defaultValueByType(propertyType: MetaPropertyType): string | number {
  if (propertyType === MetaPropertyType.NUMBER || propertyType === MetaPropertyType.FLOAT) return 0
  if (propertyType === MetaPropertyType.BOOLEAN) return 1
  if (propertyType === MetaPropertyType.DATE) return getYesterdayDateStr()
  return ''
}

function cloneCondition(cond: IPortraitRuleCondition): IPortraitRuleCondition {
  return JSON.parse(JSON.stringify(cond)) as IPortraitRuleCondition
}

function buildDefaultPropertyCondition(userProperties: IUserPropertyListItem[]): IPortraitRuleCondition {
  const meta = userProperties.find(p => !p.typeConflict && p.propertyName !== 'user_id')
    || userProperties.find(p => !p.typeConflict)
  const propertyType = meta?.propertyType || MetaPropertyType.STRING
  return {
    type: SegmentConditionType.PROPERTY,
    filter: {
      propertyName: meta?.propertyName || '',
      propertyType,
      compareType: 'EQUAL',
      propertyValue: meta ? defaultValueByType(propertyType) : '',
    },
  }
}

function buildDefaultBehaviorCondition(eventName: string): IPortraitBehaviorCondition {
  const yesterday = getYesterdayDateStr()
  return {
    type: SegmentConditionType.BEHAVIOR,
    eventName,
    aggregator: BehaviorAggregator.DID,
    timeRange: [addCalendarDays(yesterday, -6), yesterday],
  }
}

function buildDefaultEventFilter(firstProp?: { propertyName: string; propertyType: MetaPropertyType }): IAttributionAnalysisFilter {
  if (!firstProp) {
    return {
      propertyName: '',
      propertyType: MetaPropertyType.STRING,
      compareType: 'EQUAL',
      propertyValue: '',
    }
  }
  const isNumeric = firstProp.propertyType === MetaPropertyType.NUMBER || firstProp.propertyType === MetaPropertyType.FLOAT
  return {
    propertyName: firstProp.propertyName,
    propertyType: firstProp.propertyType,
    compareType: 'EQUAL' as CompareType,
    propertyValue: firstProp.propertyType === MetaPropertyType.BOOLEAN
      ? 1
      : isNumeric
        ? 0
        : firstProp.propertyType === MetaPropertyType.DATE
          ? getYesterdayDateStr()
          : '',
  }
}

function RuleGroupEditor(props: IRuleGroupEditorProps) {
  const { value, onChange, userProperties, compact } = props
  const { eventList: pointEventList, propertyList: pointPropertyList } = useModel<IPointState>('pointModel')
  const conditionGroups = Array.isArray(value?.conditionGroups) ? value.conditionGroups : []
  const yesterday = getYesterdayDateStr()

  const commitGroups = (nextGroups: IPortraitRuleGroup[]) => {
    onChange({ ...value, conditionGroups: nextGroups })
  }

  const updateGroup = (groupIndex: number, patch: Partial<IPortraitRuleGroup>) => {
    commitGroups(conditionGroups.map((g, idx) => (idx === groupIndex ? { ...g, ...patch } : g)))
  }

  const updateCondition = (groupIndex: number, condIndex: number, nextCond: IPortraitRuleCondition) => {
    const group = conditionGroups[groupIndex]
    if (!group) return
    const nextConditions = group.conditions.map((c, idx) => (idx === condIndex ? nextCond : c))
    updateGroup(groupIndex, { conditions: nextConditions })
  }

  const addGroup = () => {
    if (conditionGroups.length >= MAX_RULE_GROUPS) return
    const nextGroup: IPortraitRuleGroup = {
      logic: ConditionLogic.AND,
      conditions: [buildDefaultPropertyCondition(userProperties)],
    }
    commitGroups([...conditionGroups, nextGroup])
  }

  const copyGroup = (groupIndex: number) => {
    if (conditionGroups.length >= MAX_RULE_GROUPS) return
    const group = conditionGroups[groupIndex]
    if (!group) return
    const copy: IPortraitRuleGroup = JSON.parse(JSON.stringify(group)) as IPortraitRuleGroup
    const nextGroups = [...conditionGroups]
    nextGroups.splice(groupIndex + 1, 0, copy)
    commitGroups(nextGroups)
  }

  const removeGroup = (groupIndex: number) => {
    if (conditionGroups.length <= 1) return
    commitGroups(conditionGroups.filter((_, idx) => idx !== groupIndex))
  }

  const handleAggregatorChange = (cond: IPortraitBehaviorCondition, aggregator: BehaviorAggregator): IPortraitBehaviorCondition => {
    const { compareType, compareValue, metricPropertyName, ...rest } = cond
    if (aggregator === BehaviorAggregator.COUNT) {
      return {
        ...rest,
        aggregator,
        compareType: compareType || AggregatorCompareType.GTE,
        compareValue: compareValue ?? 1,
      }
    }
    if (aggregator === BehaviorAggregator.SUM) {
      const firstNumeric = pointPropertyList.find(
        p => p.propertyType === MetaPropertyType.NUMBER || p.propertyType === MetaPropertyType.FLOAT,
      )
      return {
        ...rest,
        aggregator,
        metricPropertyName: metricPropertyName || firstNumeric?.propertyName || '',
        compareType: compareType || AggregatorCompareType.GTE,
        compareValue: compareValue ?? 0,
      }
    }
    return { ...rest, aggregator }
  }

  const numericEventOptions = pointPropertyList
    .filter(p => p.propertyType === MetaPropertyType.NUMBER || p.propertyType === MetaPropertyType.FLOAT)
    .map(p => ({ value: p.propertyName, label: p.propertyName }))

  const eventOptions = pointEventList.map(e => ({
    value: e.eventName,
    label: e.eventAliases ? `${e.eventName}（${e.eventAliases}）` : e.eventName,
  }))

  const renderBehaviorCondition = (cond: IPortraitBehaviorCondition, groupIndex: number, condIndex: number) => {
    const updateCond = (patch: Partial<IPortraitBehaviorCondition>) => {
      const nextCond: IPortraitBehaviorCondition = { ...cond, ...patch }
      updateCondition(groupIndex, condIndex, nextCond)
    }
    const startDay = cond.timeRange?.[0] && dayjs(cond.timeRange[0]).isValid() ? dayjs(cond.timeRange[0]) : dayjs(yesterday)
    const endDay = cond.timeRange?.[1] && dayjs(cond.timeRange[1]).isValid() ? dayjs(cond.timeRange[1]) : dayjs(yesterday)
    const isCompareAgg = cond.aggregator === BehaviorAggregator.COUNT || cond.aggregator === BehaviorAggregator.SUM
    const filters = cond.filters || []

    const copyBehaviorCond = () => {
      const group = conditionGroups[groupIndex]
      if (!group) return
      const nextConditions = [...group.conditions]
      nextConditions.splice(condIndex + 1, 0, cloneCondition(cond))
      updateGroup(groupIndex, { conditions: nextConditions })
    }

    const removeBehaviorCond = () => {
      const group = conditionGroups[groupIndex]
      if (!group) return
      updateGroup(groupIndex, { conditions: group.conditions.filter((_, idx) => idx !== condIndex) })
    }

    const addEventFilter = () => {
      if (filters.length >= MAX_EVENT_FILTERS) return
      updateCond({ filters: [...filters, buildDefaultEventFilter(pointPropertyList[0])] })
    }

    return (
      <div className={styles.behaviorCard}>
        <div className={styles.behaviorMainRow}>
          <Space wrap size={8}>
            <span className={styles.fieldLabel}>事件</span>
            <AutoComplete
              style={{ width: 220 }}
              placeholder="选择或输入事件名"
              aria-label="行为事件"
              value={cond.eventName}
              options={eventOptions}
              filterOption={(input, option) => String(option?.value || '').toLowerCase().includes(input.toLowerCase())
                || String(option?.label || '').toLowerCase().includes(input.toLowerCase())}
              onChange={v => updateCond({ eventName: v })}
            />
            <Select
              style={{ width: 130 }}
              aria-label="聚合方式"
              value={cond.aggregator}
              onChange={v => updateCond(handleAggregatorChange(cond, v))}
              options={[
                { value: BehaviorAggregator.DID, label: '触发过' },
                { value: BehaviorAggregator.DID_NOT, label: '未触发' },
                { value: BehaviorAggregator.COUNT, label: '触发次数' },
                { value: BehaviorAggregator.SUM, label: '累计值' },
              ]}
            />
            {cond.aggregator === BehaviorAggregator.SUM && (
              <Select
                showSearch
                optionFilterProp="label"
                style={{ width: 180 }}
                placeholder="选择数值事件属性"
                aria-label="数值事件属性"
                value={cond.metricPropertyName || undefined}
                options={numericEventOptions}
                onChange={v => updateCond({ metricPropertyName: v })}
              />
            )}
            {isCompareAgg && (
              <>
                <Select
                  style={{ width: 100 }}
                  aria-label="聚合比较符"
                  value={cond.compareType || AggregatorCompareType.GTE}
                  onChange={v => updateCond({ compareType: v })}
                  options={Object.values(AggregatorCompareType).map(v => ({
                    value: v,
                    label: AGGREGATOR_COMPARE_TEXT[v],
                  }))}
                />
                <InputNumber
                  aria-label="聚合比较值"
                  value={cond.compareValue}
                  onChange={v => updateCond({ compareValue: v ?? 0 })}
                  min={cond.aggregator === BehaviorAggregator.COUNT ? 0 : undefined}
                  precision={cond.aggregator === BehaviorAggregator.COUNT ? 0 : undefined}
                  placeholder={cond.aggregator === BehaviorAggregator.COUNT ? '次数' : '数值'}
                  style={{ width: 110 }}
                />
              </>
            )}
            <span className={styles.fieldLabel}>时间</span>
            <RangePicker
              aria-label="行为时间范围"
              value={[startDay, endDay]}
              allowClear={false}
              format="YYYY-MM-DD"
              disabledDate={current => Boolean(current && current.format('YYYY-MM-DD') > yesterday)}
              onChange={dates => {
                if (dates?.[0] && dates?.[1]) {
                  updateCond({ timeRange: [dates[0].format('YYYY-MM-DD'), dates[1].format('YYYY-MM-DD')] })
                }
              }}
            />
            <Button type="link" size="small" htmlType="button" onClick={copyBehaviorCond}>
              复制
            </Button>
            <Button type="link" size="small" htmlType="button" onClick={removeBehaviorCond}>
              删除
            </Button>
          </Space>
        </div>
        <div className={styles.eventFilterSection}>
          <Space wrap size={8} align="center">
            <span className={styles.fieldLabel}>事件属性筛选（且）</span>
            <Button
              type="link"
              size="small"
              htmlType="button"
              disabled={filters.length >= MAX_EVENT_FILTERS}
              onClick={addEventFilter}
            >
              + 添加筛选
            </Button>
          </Space>
          <FilterSelector
            value={filters}
            onChange={nextFilters => updateCond({ filters: nextFilters })}
          />
        </div>
      </div>
    )
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.hintText}>
          {compact ? '条件组（组间为“且”关系）' : '满足以下所有条件组（组间为“且”关系）'}
        </span>
        <Button
          size="small"
          htmlType="button"
          disabled={conditionGroups.length >= MAX_RULE_GROUPS}
          onClick={addGroup}
        >
          + 添加条件组
        </Button>
      </div>
      <div className={styles.groupList}>
        {conditionGroups.map((group, groupIndex) => (
          <div className={styles.groupCard} key={`group_${groupIndex}`}>
            <div className={styles.groupHeader}>
              <Space wrap size={8} align="center">
                <span className={styles.groupTitle}>条件组 {groupIndex + 1}</span>
                <Tag color="blue">{groupIndex === 0 ? '起始组' : '组间：且'}</Tag>
              </Space>
              <Space wrap size={8} align="center">
                <span className={styles.hintText}>组内关系：</span>
                <Radio.Group
                  size="small"
                  aria-label={`条件组 ${groupIndex + 1} 组内关系`}
                  value={group.logic}
                  onChange={e => updateGroup(groupIndex, { logic: e.target.value as ConditionLogic })}
                  options={[
                    { label: '且(AND)', value: ConditionLogic.AND },
                    { label: '或(OR)', value: ConditionLogic.OR },
                  ]}
                />
                <Button
                  type="link"
                  size="small"
                  htmlType="button"
                  disabled={conditionGroups.length >= MAX_RULE_GROUPS}
                  onClick={() => copyGroup(groupIndex)}
                >
                  复制本组
                </Button>
                <Button
                  type="link"
                  size="small"
                  danger
                  htmlType="button"
                  disabled={conditionGroups.length <= 1}
                  onClick={() => removeGroup(groupIndex)}
                >
                  删除本组
                </Button>
              </Space>
            </div>
            {group.conditions.length === 0 ? (
              <div className={styles.emptyHint}>暂无条件，请点击下方按钮添加用户属性或行为条件</div>
            ) : (
              <div className={styles.conditionList}>
                {group.conditions.map((cond, condIndex) => (
                  <div className={styles.conditionRow} key={`cond_${groupIndex}_${condIndex}`}>
                    <div className={styles.logicCol}>
                      {condIndex === 0 ? (
                        <span className={styles.startDot} aria-hidden="true" />
                      ) : (
                        <Tag
                          className={styles.logicTag}
                          color={group.logic === ConditionLogic.OR ? 'orange' : 'default'}
                        >
                          {group.logic === ConditionLogic.OR ? '或' : '且'}
                        </Tag>
                      )}
                    </div>
                    <div className={styles.conditionBody}>
                      {cond.type === SegmentConditionType.PROPERTY ? (
                        <div className={styles.filterItemWrap}>
                          <FilterItem
                            filterItem={{
                              propertyName: cond.filter.propertyName || '',
                              propertyType: cond.filter.propertyType || MetaPropertyType.STRING,
                              compareType: cond.filter.compareType || 'EQUAL',
                              propertyValue: cond.filter.propertyValue ?? '',
                            }}
                            propertyList={userProperties}
                            onChange={filter => updateCondition(groupIndex, condIndex, { ...cond, filter })}
                            onCopy={() => {
                              const nextConditions = [...group.conditions]
                              nextConditions.splice(condIndex + 1, 0, cloneCondition(cond))
                              updateGroup(groupIndex, { conditions: nextConditions })
                            }}
                            onRemove={() => {
                              updateGroup(groupIndex, {
                                conditions: group.conditions.filter((_, idx) => idx !== condIndex),
                              })
                            }}
                          />
                        </div>
                      ) : (
                        renderBehaviorCondition(cond, groupIndex, condIndex)
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <Space wrap size={8}>
              <Button
                size="small"
                htmlType="button"
                onClick={() => updateGroup(groupIndex, {
                  conditions: [...group.conditions, buildDefaultPropertyCondition(userProperties)],
                })}
              >
                + 用户属性条件
              </Button>
              <Button
                size="small"
                htmlType="button"
                onClick={() => updateGroup(groupIndex, {
                  conditions: [...group.conditions, buildDefaultBehaviorCondition(pointEventList[0]?.eventName || '')],
                })}
              >
                + 行为条件
              </Button>
            </Space>
          </div>
        ))}
      </div>
    </div>
  )
}

export default RuleGroupEditor
