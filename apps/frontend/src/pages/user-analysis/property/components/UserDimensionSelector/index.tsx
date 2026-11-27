import React, { memo } from 'react'
import { Button, Input, InputNumber, Select, Space } from 'antd'
import {
  IUserPropertyDimension,
  IUserPropertyListItem,
  IUserPropertyNumericBucket,
  MetaPropertyType,
} from '@probe-x/shared-types/src'
import * as styles from '../../styles.module.scss'

interface IUserDimensionSelectorProps {
  value: IUserPropertyDimension[]
  propertyList: IUserPropertyListItem[]
  loading?: boolean
  onChange: (value: IUserPropertyDimension[]) => void
}

function UserDimensionSelector(props: IUserDimensionSelectorProps) {
  const { value, propertyList, loading, onChange } = props
  const defaultProperty = propertyList.find(item => item.propertyName === 'user_id' && !item.typeConflict) || propertyList.find(item => !item.typeConflict)

  const update = (index: number, patch: Partial<IUserPropertyDimension>) => {
    const next = [...value]
    next[index] = { ...next[index], ...patch }
    onChange(next)
  }
  const updateBucket = (dimensionIndex: number, bucketIndex: number, patch: Partial<IUserPropertyNumericBucket>) => {
    const buckets = [...(value[dimensionIndex].numericBuckets || [])]
    buckets[bucketIndex] = { ...buckets[bucketIndex], ...patch }
    update(dimensionIndex, { numericBuckets: buckets })
  }

  return (
    <div className={styles.dimensionList}>
      {value.map((dimension, index) => {
        const property = propertyList.find(item => item.propertyName === dimension.propertyName)
        const numeric = property && [MetaPropertyType.NUMBER, MetaPropertyType.FLOAT].includes(property.propertyType)
        const date = property?.propertyType === MetaPropertyType.DATE
        return (
          <div className={styles.dimensionItem} key={index}>
            <Space wrap align="start">
              <Select
                aria-label={`分组维度 ${index + 1}`}
                showSearch
                optionFilterProp="label"
                style={{ width: 220 }}
                value={dimension.propertyName}
                loading={loading}
                options={propertyList.map(item => ({
                  value: item.propertyName,
                  label: `${item.propertyName}${item.typeConflict ? '（类型冲突）' : ''}`,
                  disabled: item.typeConflict,
                }))}
                onChange={propertyName => {
                  const nextProperty = propertyList.find(item => item.propertyName === propertyName)
                  if (!nextProperty) return
                  update(index, {
                    propertyName,
                    propertyType: nextProperty.propertyType,
                    numericMode: 'RAW',
                    numericBuckets: undefined,
                    dateGranularity: 'NONE',
                  })
                }}
              />
              {numeric && (
                <Select
                  aria-label={`数值分组方式 ${index + 1}`}
                  style={{ width: 140 }}
                  value={dimension.numericMode || 'RAW'}
                  options={[{ value: 'RAW', label: '原始值' }, { value: 'CUSTOM', label: '自定义区间' }]}
                  onChange={numericMode => update(index, {
                    numericMode,
                    numericBuckets: numericMode === 'CUSTOM' ? [{ min: 0, max: 100 }] : undefined,
                  })}
                />
              )}
              {date && (
                <Select
                  aria-label={`日期汇总方式 ${index + 1}`}
                  style={{ width: 140 }}
                  value={dimension.dateGranularity || 'NONE'}
                  options={[
                    { value: 'NONE', label: '不汇总' },
                    { value: 'DAY', label: '按日' },
                    { value: 'WEEK', label: '按周' },
                    { value: 'MONTH', label: '按月' },
                    { value: 'YEAR', label: '按年' },
                  ]}
                  onChange={dateGranularity => update(index, { dateGranularity })}
                />
              )}
              <Button htmlType="button" danger onClick={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}>
                删除维度
              </Button>
            </Space>
            {numeric && dimension.numericMode === 'CUSTOM' && (
              <div className={styles.bucketList}>
                <div className={styles.bucketHint}>区间为 [min,max)，留空表示无界；桶外归入“其他”，缺失归入“空值”。</div>
                {(dimension.numericBuckets || []).map((bucket, bucketIndex) => (
                  <Space wrap key={bucketIndex} className={styles.bucketRow}>
                    <InputNumber
                      aria-label={`区间 ${bucketIndex + 1} 下端`}
                      placeholder="最小值"
                      value={bucket.min}
                      onChange={min => updateBucket(index, bucketIndex, { min })}
                    />
                    <span>≤ 值 &lt;</span>
                    <InputNumber
                      aria-label={`区间 ${bucketIndex + 1} 上端`}
                      placeholder="最大值"
                      value={bucket.max}
                      onChange={max => updateBucket(index, bucketIndex, { max })}
                    />
                    <Input
                      aria-label={`区间 ${bucketIndex + 1} 名称`}
                      placeholder="区间名称（可选）"
                      value={bucket.label}
                      onChange={event => updateBucket(index, bucketIndex, { label: event.target.value })}
                    />
                    <Button
                      htmlType="button"
                      type="link"
                      disabled={(dimension.numericBuckets || []).length <= 1}
                      onClick={() => update(index, {
                        numericBuckets: (dimension.numericBuckets || []).filter((_, itemIndex) => itemIndex !== bucketIndex),
                      })}
                    >
                      删除区间
                    </Button>
                  </Space>
                ))}
                <Button
                  htmlType="button"
                  type="dashed"
                  disabled={(dimension.numericBuckets || []).length >= 20}
                  onClick={() => update(index, {
                    numericBuckets: [...(dimension.numericBuckets || []), { min: null, max: null }],
                  })}
                >
                  添加区间
                </Button>
              </div>
            )}
          </div>
        )
      })}
      <Button
        htmlType="button"
        type="dashed"
        disabled={!defaultProperty || value.length >= 5}
        onClick={() => onChange([...value, {
          propertyName: defaultProperty.propertyName,
          propertyType: defaultProperty.propertyType,
          numericMode: 'RAW',
          dateGranularity: 'NONE',
        }])}
      >
        添加分组维度
      </Button>
    </div>
  )
}

export default memo(UserDimensionSelector)
