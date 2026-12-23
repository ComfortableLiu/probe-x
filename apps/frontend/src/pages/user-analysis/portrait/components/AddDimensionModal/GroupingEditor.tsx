import React from 'react'
import { Button, DatePicker, Input, InputNumber, Radio, Select } from 'antd'
import { MetaPropertyType } from '@probe-x/shared-types/src'
import type {
  IPortraitValueGrouping,
  IUserPropertyNumericBucket,
  PortraitNumericMode,
  UserPropertyDateGranularity,
} from '@probe-x/shared-types/src'
import { MAX_PORTRAIT_NUMERIC_BUCKETS } from '@probe-x/shared-types/src'
import { appendCustomBucket } from '../../utils'
import * as styles from './styles.module.scss'

export interface IGroupingEditorValue {
  numericMode?: PortraitNumericMode
  numericBuckets?: IUserPropertyNumericBucket[]
  dateGranularity?: UserPropertyDateGranularity
}

export interface IGroupingEditorProps {
  propertyType: MetaPropertyType
  value: {
    numericMode?: PortraitNumericMode
    numericBuckets?: IUserPropertyNumericBucket[]
    dateGranularity?: UserPropertyDateGranularity
  }
  onChange: (patch: {
    numericMode?: PortraitNumericMode
    numericBuckets?: IUserPropertyNumericBucket[]
    dateGranularity?: UserPropertyDateGranularity
  }) => void
  disabledCustom?: boolean
}

export function createDimId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function previewBucketError(buckets?: IUserPropertyNumericBucket[]): string | null {
  if (!Array.isArray(buckets) || buckets.length < 1 || buckets.length > MAX_PORTRAIT_NUMERIC_BUCKETS) {
    return `自定义区间数量需在 1 到 ${MAX_PORTRAIT_NUMERIC_BUCKETS} 个之间`
  }
  const normalized: Array<{ min: number | null; max: number | null }> = []
  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i]
    const min = b?.min ?? null
    const max = b?.max ?? null
    if (min === null && max === null) return `第 ${i + 1} 个区间的上下限不能同时为空`
    if (min !== null && (typeof min !== 'number' || !Number.isFinite(min))) return `第 ${i + 1} 个区间下限须为有效数字`
    if (max !== null && (typeof max !== 'number' || !Number.isFinite(max))) return `第 ${i + 1} 个区间上限须为有效数字`
    if (min !== null && max !== null && min >= max) return `第 ${i + 1} 个区间下限必须小于上限`
    normalized.push({ min, max })
  }
  for (let i = 0; i < normalized.length; i++) {
    for (let j = i + 1; j < normalized.length; j++) {
      const a = normalized[i]
      const b = normalized[j]
      const overlap = (a.min === null || b.max === null || a.min < b.max)
        && (b.min === null || a.max === null || b.min < a.max)
      if (overlap) return '自定义区间不能重叠（区间含义为左闭右开 [min, max)）'
    }
  }
  return null
}

export function getGroupingPreviewError(propertyType: MetaPropertyType, grouping: IGroupingEditorValue): string | null {
  const isNumeric = propertyType === MetaPropertyType.NUMBER || propertyType === MetaPropertyType.FLOAT
  if (isNumeric && (grouping.numericMode || 'DEFAULT') === 'CUSTOM') {
    return previewBucketError(grouping.numericBuckets)
  }
  return null
}

export function buildValueGrouping(propertyType: MetaPropertyType, grouping: IGroupingEditorValue): IPortraitValueGrouping {
  const isNumeric = propertyType === MetaPropertyType.NUMBER || propertyType === MetaPropertyType.FLOAT
  const numericMode: PortraitNumericMode = isNumeric ? (grouping.numericMode || 'DEFAULT') : 'DISCRETE'
  return {
    numericMode,
    ...(isNumeric && numericMode === 'CUSTOM'
      ? { numericBuckets: (grouping.numericBuckets || []).map(b => ({ ...b })) }
      : {}),
    ...(propertyType === MetaPropertyType.DATE ? { dateGranularity: grouping.dateGranularity || 'NONE' } : {}),
  }
}

const DEFAULT_CUSTOM_BUCKETS: IUserPropertyNumericBucket[] = [
  { min: 0, max: 100 },
  { min: 100, max: null },
]

function GroupingEditor(props: IGroupingEditorProps) {
  const { propertyType, value, onChange, disabledCustom } = props
  const isNumeric = propertyType === MetaPropertyType.NUMBER || propertyType === MetaPropertyType.FLOAT
  const isDate = propertyType === MetaPropertyType.DATE

  if (isNumeric) {
    const mode = value.numericMode || 'DEFAULT'
    const buckets = value.numericBuckets?.length ? value.numericBuckets : [{ min: null, max: null }]
    const bucketError = mode === 'CUSTOM' ? previewBucketError(value.numericBuckets || buckets) : null

    const updateBucket = (index: number, patch: Partial<IUserPropertyNumericBucket>) => {
      const next = buckets.map((b, i) => (i === index ? { ...b, ...patch } : { ...b }))
      onChange({ numericBuckets: next })
    }

    const removeBucket = (index: number) => {
      if (buckets.length <= 1) return
      onChange({ numericBuckets: buckets.filter((_, i) => i !== index).map(b => ({ ...b })) })
    }

    const addBucket = () => {
      if (buckets.length >= MAX_PORTRAIT_NUMERIC_BUCKETS) return
      onChange({ numericBuckets: appendCustomBucket(buckets, MAX_PORTRAIT_NUMERIC_BUCKETS) })
    }

    return (
      <div className={styles.groupingBox}>
        <div className={styles.fieldLabel}>数值分组方式</div>
        <Radio.Group
          aria-label="数值分组方式"
          value={mode}
          onChange={e => {
            const nextMode = e.target.value as PortraitNumericMode
            if (nextMode === 'CUSTOM') {
              onChange({
                numericMode: 'CUSTOM',
                numericBuckets: value.numericBuckets?.length
                  ? value.numericBuckets.map(b => ({ ...b }))
                  : DEFAULT_CUSTOM_BUCKETS.map(b => ({ ...b })),
              })
            } else {
              onChange({ numericMode: nextMode })
            }
          }}
          options={[
            { value: 'DEFAULT', label: '默认区间' },
            { value: 'DISCRETE', label: '离散数字' },
            { value: 'CUSTOM', label: '自定义区间', disabled: disabledCustom },
          ]}
        />
        {mode === 'CUSTOM' ? (
          <div className={styles.bucketList}>
            {buckets.map((b, index) => (
              <div className={styles.bucketRow} key={`bucket_${index}`}>
                <InputNumber
                  placeholder="下限(可空)"
                  aria-label={`区间 ${index + 1} 下限`}
                  value={b.min ?? null}
                  onChange={v => updateBucket(index, { min: v ?? null })}
                />
                <InputNumber
                  placeholder="上限(可空)"
                  aria-label={`区间 ${index + 1} 上限`}
                  value={b.max ?? null}
                  onChange={v => updateBucket(index, { max: v ?? null })}
                />
                <Input
                  style={{ width: 140 }}
                  placeholder="显示名(选填)"
                  aria-label={`区间 ${index + 1} 显示名`}
                  value={b.label || ''}
                  maxLength={50}
                  onChange={e => updateBucket(index, { label: e.target.value })}
                />
                <Button
                  type="link"
                  size="small"
                  danger
                  htmlType="button"
                  disabled={buckets.length <= 1}
                  onClick={() => removeBucket(index)}
                >
                  删除
                </Button>
                <span className={styles.hint}>
                  含下限、不含上限：{b.min ?? '-∞'} ≤ x &lt; {b.max ?? '+∞'}
                </span>
              </div>
            ))}
            <div>
              <Button
                size="small"
                htmlType="button"
                disabled={buckets.length >= MAX_PORTRAIT_NUMERIC_BUCKETS}
                onClick={addBucket}
              >
                + 添加区间
              </Button>
            </div>
            {bucketError ? <div className={styles.errorText}>{bucketError}</div> : null}
          </div>
        ) : null}
      </div>
    )
  }

  if (isDate) {
    return (
      <div className={styles.groupingBox}>
        <div className={styles.fieldLabel}>日期汇总粒度</div>
        <Select
          aria-label="日期汇总粒度"
          style={{ width: 200 }}
          value={value.dateGranularity || 'NONE'}
          onChange={v => onChange({ dateGranularity: v })}
          options={[
            { value: 'NONE', label: '不汇总' },
            { value: 'DAY', label: '按日' },
            { value: 'WEEK', label: '按周（周一起）' },
            { value: 'MONTH', label: '按月' },
            { value: 'YEAR', label: '按年' },
          ]}
        />
      </div>
    )
  }

  return <div className={styles.hint}>按属性取值离散分组</div>
}

export { GroupingEditor }
export default GroupingEditor
