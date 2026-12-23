import React, { useState } from 'react'
import { AutoComplete, Button, DatePicker, Radio, Select, Space, message } from 'antd'
import { useDispatch } from 'react-redux'
import dayjs from 'dayjs'
import {
  MAX_PORTRAIT_BEHAVIOR_DIMENSIONS,
  MetaPropertyType,
} from '@probe-x/shared-types/src'
import type {
  CompareType,
  IAttributionAnalysisFilter,
  IPortraitBehaviorDimension,
} from '@probe-x/shared-types/src'
import { useModel } from '@/hooks'
import type { Dispatch } from '@/store/storeContext'
import FilterSelector from '@pages/data-analysis/components/FilterSelector'
import type { IUserPortraitAnalysisState } from '../../type'
import { addCalendarDays, createDefaultDisplay, getYesterdayDateStr } from '../../utils'
import GroupingEditor, { createDimId, getGroupingPreviewError } from './GroupingEditor'
import type { IGroupingEditorValue } from './GroupingEditor'
import * as styles from './styles.module.scss'

export interface IBehaviorDimFormProps {
  eventList: Array<{ eventName: string; eventAliases?: string }>
  eventPropertyList: Array<{ propertyName: string; propertyType: MetaPropertyType }>
}

const { RangePicker } = DatePicker
const MAX_EVENT_FILTERS = 20

function buildDefaultEventFilter(firstProp?: { propertyName: string; propertyType: MetaPropertyType }): IAttributionAnalysisFilter {
  if (!firstProp) {
    return { propertyName: '', propertyType: MetaPropertyType.STRING, compareType: 'EQUAL', propertyValue: '' }
  }
  const isNum = firstProp.propertyType === MetaPropertyType.NUMBER || firstProp.propertyType === MetaPropertyType.FLOAT
  return {
    propertyName: firstProp.propertyName,
    propertyType: firstProp.propertyType,
    compareType: 'EQUAL' as CompareType,
    propertyValue: firstProp.propertyType === MetaPropertyType.BOOLEAN
      ? 1
      : isNum
        ? 0
        : firstProp.propertyType === MetaPropertyType.DATE
          ? getYesterdayDateStr()
          : '',
  }
}

function BehaviorDimForm(props: IBehaviorDimFormProps) {
  const { eventList, eventPropertyList } = props
  const dispatch = useDispatch<Dispatch>()
  const { draft } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const yesterday = getYesterdayDateStr()

  const [behaviorMode, setBehaviorMode] = useState<'BEHAVIOR_METRIC' | 'EVENT_PROPERTY'>('BEHAVIOR_METRIC')
  const [eventName, setEventName] = useState('')
  const [timeRange, setTimeRange] = useState<[string, string]>([addCalendarDays(yesterday, -6), yesterday])
  const [filters, setFilters] = useState<IAttributionAnalysisFilter[]>([])
  const [metric, setMetric] = useState<'COUNT' | 'SUM'>('COUNT')
  const [metricPropertyName, setMetricPropertyName] = useState('')
  const [metricGrouping, setMetricGrouping] = useState<IGroupingEditorValue>({ numericMode: 'DEFAULT' })
  const [propName, setPropName] = useState<string | undefined>(undefined)
  const [valueMode, setValueMode] = useState<'FIRST' | 'LAST' | 'REACH'>('FIRST')

  const behaviorCount = draft.dimensions.filter(d => d.kind === 'BEHAVIOR').length
  const numericEventOptions = eventPropertyList
    .filter(p => p.propertyType === MetaPropertyType.NUMBER || p.propertyType === MetaPropertyType.FLOAT)
    .map(p => ({ value: p.propertyName, label: p.propertyName }))
  const metricGroupingError = getGroupingPreviewError(
    metric === 'SUM' ? MetaPropertyType.FLOAT : MetaPropertyType.NUMBER,
    metricGrouping,
  )

  const disabled = !eventName.trim()
    || behaviorCount >= MAX_PORTRAIT_BEHAVIOR_DIMENSIONS
    || (behaviorMode === 'BEHAVIOR_METRIC' && (Boolean(metricGroupingError) || (metric === 'SUM' && !metricPropertyName.trim())))
    || (behaviorMode === 'EVENT_PROPERTY' && !(propName || '').trim())
    || !timeRange[0]
    || !timeRange[1]

  const eventOptions = eventList.map(e => ({
    value: e.eventName,
    label: e.eventAliases ? `${e.eventName}（${e.eventAliases}）` : e.eventName,
  }))

  const startDay = timeRange[0] && dayjs(timeRange[0]).isValid() ? dayjs(timeRange[0]) : dayjs(yesterday)
  const endDay = timeRange[1] && dayjs(timeRange[1]).isValid() ? dayjs(timeRange[1]) : dayjs(yesterday)

  const valueModeHint = valueMode === 'FIRST'
    ? '按用户在时间范围内首次触发该事件时的属性值分组，每个用户只计入一组'
    : valueMode === 'LAST'
      ? '按用户在时间范围内末次触发该事件时的属性值分组，每个用户只计入一组'
      : '按用户在时间范围内触发过的全部属性值统计去重人数；同一用户触发多个不同属性值时会分别计入各组，各组占比之和可能超过 100%'

  const handleAdd = () => {
    if (disabled) return
    const common = {
      id: createDimId('beh'),
      kind: 'BEHAVIOR' as const,
      eventName: eventName.trim(),
      ...(filters.length ? { filters: filters.map(f => ({ ...f })) } : {}),
      timeRange: [timeRange[0], timeRange[1]] as [string, string],
      display: createDefaultDisplay('BEHAVIOR'),
    }
    const dim: IPortraitBehaviorDimension = behaviorMode === 'BEHAVIOR_METRIC'
      ? {
        ...common,
        behaviorMode: 'BEHAVIOR_METRIC',
        metric,
        ...(metric === 'SUM' ? { metricPropertyName: metricPropertyName.trim() } : {}),
        numericMode: metricGrouping.numericMode || 'DEFAULT',
        ...(metricGrouping.numericMode === 'CUSTOM'
          ? { numericBuckets: (metricGrouping.numericBuckets || []).map(b => ({ ...b })) }
          : {}),
      }
      : {
        ...common,
        behaviorMode: 'EVENT_PROPERTY',
        propertyName: (propName || '').trim(),
        ...(eventPropertyList.find(p => p.propertyName === propName)?.propertyType
          ? { propertyType: eventPropertyList.find(p => p.propertyName === propName)?.propertyType }
          : {}),
        valueMode,
      }
    dispatch.userPortraitAnalysisModel.addDimensions([dim])
    message.success('已添加用户行为分布')
  }

  return (
    <div className={styles.formContainer}>
      <Radio.Group
        aria-label="行为分布模式"
        value={behaviorMode}
        onChange={e => setBehaviorMode(e.target.value as 'BEHAVIOR_METRIC' | 'EVENT_PROPERTY')}
        options={[
          { value: 'BEHAVIOR_METRIC', label: '行为指标分组（如人均购买次数分层）' },
          { value: 'EVENT_PROPERTY', label: '事件属性分布（某事件属性的取值分布）' },
        ]}
      />
      <div className={styles.formRow}>
        <span className={styles.fieldLabel}>行为事件</span>
        <AutoComplete
          style={{ width: 260 }}
          placeholder="选择或输入事件名"
          aria-label="行为分布事件"
          value={eventName}
          options={eventOptions}
          filterOption={(input, option) => String(option?.value || '').toLowerCase().includes(input.toLowerCase())
            || String(option?.label || '').toLowerCase().includes(input.toLowerCase())}
          onChange={v => setEventName(v)}
        />
      </div>
      <div className={styles.formRow}>
        <span className={styles.fieldLabel}>行为时间范围</span>
        <RangePicker
          aria-label="行为分布时间范围"
          value={[startDay, endDay]}
          allowClear={false}
          format="YYYY-MM-DD"
          disabledDate={current => Boolean(current && current.format('YYYY-MM-DD') > yesterday)}
          onChange={dates => {
            if (dates?.[0] && dates?.[1]) {
              setTimeRange([dates[0].format('YYYY-MM-DD'), dates[1].format('YYYY-MM-DD')])
            }
          }}
        />
        <span className={styles.hint}>行为数据离线统计至昨日（T+1），不可选择今天及未来日期</span>
      </div>

      <div className={styles.filterBox}>
        <Space wrap size={8}>
          <span className={styles.fieldLabel}>事件属性筛选（且）</span>
          <Button
            type="link"
            size="small"
            htmlType="button"
            disabled={filters.length >= MAX_EVENT_FILTERS}
            onClick={() => setFilters(prev => [...prev, buildDefaultEventFilter(eventPropertyList[0])])}
          >
            + 添加筛选
          </Button>
        </Space>
        <FilterSelector value={filters} onChange={next => setFilters(next)} />
      </div>

      {behaviorMode === 'BEHAVIOR_METRIC' ? (
        <>
          <div className={styles.formRow}>
            <span className={styles.fieldLabel}>行为指标</span>
            <Radio.Group
              aria-label="行为指标类型"
              value={metric}
              onChange={e => {
                const nextMetric = e.target.value as 'COUNT' | 'SUM'
                setMetric(nextMetric)
                if (nextMetric === 'SUM' && !metricPropertyName) {
                  const firstNum = numericEventOptions[0]?.value || ''
                  setMetricPropertyName(firstNum)
                }
              }}
              options={[
                { value: 'COUNT', label: '触发次数' },
                { value: 'SUM', label: '累计金额/数值' },
              ]}
            />
          </div>
          {metric === 'SUM' ? (
            <div className={styles.formRow}>
              <span className={styles.fieldLabel}>数值事件属性</span>
              <Select
                showSearch
                optionFilterProp="label"
                style={{ width: 240 }}
                placeholder="选择数值事件属性"
                aria-label="行为指标数值事件属性"
                value={metricPropertyName || undefined}
                options={numericEventOptions}
                onChange={v => setMetricPropertyName(v)}
              />
            </div>
          ) : null}
          <div className={styles.fieldBlock}>
            <GroupingEditor
              propertyType={metric === 'SUM' ? MetaPropertyType.FLOAT : MetaPropertyType.NUMBER}
              value={metricGrouping}
              onChange={patch => setMetricGrouping(prev => ({ ...prev, ...patch }))}
            />
          </div>
        </>
      ) : (
        <>
          <div className={styles.formRow}>
            <span className={styles.fieldLabel}>事件属性</span>
            <Select
              showSearch
              optionFilterProp="label"
              style={{ width: 260 }}
              placeholder="选择事件属性"
              aria-label="事件属性"
              value={propName}
              options={eventPropertyList.map(p => ({ value: p.propertyName, label: p.propertyName }))}
              onChange={v => setPropName(v)}
            />
          </div>
          <div className={styles.fieldBlock}>
            <span className={styles.fieldLabel}>取值口径</span>
            <Radio.Group
              aria-label="事件属性取值口径"
              value={valueMode}
              onChange={e => setValueMode(e.target.value as 'FIRST' | 'LAST' | 'REACH')}
              options={[
                { value: 'FIRST', label: '首次触发属性值' },
                { value: 'LAST', label: '末次触发属性值' },
                { value: 'REACH', label: '触达人数（去重，占比可叠加）' },
              ]}
            />
            <div className={styles.hint}>{valueModeHint}</div>
          </div>
        </>
      )}

      <Space wrap size={12}>
        <Button type="primary" htmlType="button" disabled={disabled} onClick={handleAdd}>
          添加行为分布
        </Button>
        <span className={styles.hint}>已添加 {behaviorCount} / {MAX_PORTRAIT_BEHAVIOR_DIMENSIONS} 个行为分布</span>
      </Space>
    </div>
  )
}

export default BehaviorDimForm
