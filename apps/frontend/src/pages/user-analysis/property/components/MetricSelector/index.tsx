import React, { memo } from 'react'
import { Select, Space } from 'antd'
import {
  IUserPropertyListItem,
  IUserPropertyMetric,
  MetaPropertyType,
  UserPropertyMetricType,
} from '@probe-x/shared-types/src'

interface IMetricSelectorProps {
  value: IUserPropertyMetric
  propertyList: IUserPropertyListItem[]
  loading?: boolean
  onChange: (value: IUserPropertyMetric) => void
}

const TYPE_LABELS: Record<UserPropertyMetricType, string> = {
  USER_COUNT: '用户数',
  DISTINCT_COUNT: '去重数',
  SUM: '总和',
  AVG: '均值',
  MAX: '最大值',
  MIN: '最小值',
}

function MetricSelector(props: IMetricSelectorProps) {
  const { value, propertyList, loading, onChange } = props
  const selectedProperty = propertyList.find(item => item.propertyName === value.propertyName)
  const numeric = selectedProperty && [MetaPropertyType.NUMBER, MetaPropertyType.FLOAT].includes(selectedProperty.propertyType)

  return (
    <Space wrap>
      <Select
        aria-label="分析指标"
        style={{ width: 140 }}
        value={value.type}
        options={Object.entries(TYPE_LABELS).map(([type, label]) => ({
          value: type,
          label,
          disabled: ['SUM', 'AVG', 'MAX', 'MIN'].includes(type) && !numeric,
        }))}
        onChange={(type: UserPropertyMetricType) => {
          onChange(type === 'USER_COUNT'
            ? { type }
            : { ...value, type })
        }}
      />
      {value.type !== 'USER_COUNT' && (
        <Select
          aria-label="指标属性"
          showSearch
          optionFilterProp="label"
          style={{ minWidth: 220 }}
          placeholder="选择用户属性"
          loading={loading}
          value={value.propertyName}
          options={propertyList.map(property => ({
            value: property.propertyName,
            label: `${property.propertyName}${property.typeConflict ? '（类型冲突）' : ''}`,
            disabled: property.typeConflict,
          }))}
          onChange={propertyName => {
            const property = propertyList.find(item => item.propertyName === propertyName)
            if (!property) return
            onChange({
              ...value,
              propertyName,
              propertyType: property.propertyType,
            })
          }}
        />
      )}
    </Space>
  )
}

export default memo(MetricSelector)
