import React, { useState } from 'react'
import { Button, DatePicker, Input, Select, Space, message } from 'antd'
import { useDispatch } from 'react-redux'
import dayjs from 'dayjs'
import {
  MAX_PORTRAIT_PROPERTY_DIMENSIONS,
  MetaPropertyType,
} from '@probe-x/shared-types/src'
import type { IPortraitPropertyDimension, IUserPropertyListItem } from '@probe-x/shared-types/src'
import { useModel } from '@/hooks'
import type { Dispatch } from '@/store/storeContext'
import type { IUserPortraitAnalysisState } from '../../type'
import { createDefaultDisplay } from '../../utils'
import GroupingEditor, { createDimId, getGroupingPreviewError } from './GroupingEditor'
import type { IGroupingEditorValue } from './GroupingEditor'
import * as styles from './styles.module.scss'

export interface IPropertyDimFormProps {
  propertyList: IUserPropertyListItem[]
  propertyListLoading?: boolean
}

function PropertyDimForm(props: IPropertyDimFormProps) {
  const { propertyList, propertyListLoading } = props
  const dispatch = useDispatch<Dispatch>()
  const { draft } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const [titleInput, setTitleInput] = useState('')
  const [propertyName, setPropertyName] = useState<string | undefined>(undefined)
  const [grouping, setGrouping] = useState<IGroupingEditorValue>({ numericMode: 'DEFAULT', dateGranularity: 'NONE' })
  const [profileAsOf, setProfileAsOf] = useState<string | undefined>(undefined)

  const propCount = draft.dimensions.filter(d => d.kind === 'PROPERTY').length
  const meta = propertyList.find(p => p.propertyName === propertyName)
  const isNumeric = meta?.propertyType === MetaPropertyType.NUMBER || meta?.propertyType === MetaPropertyType.FLOAT
  const groupingError = meta ? getGroupingPreviewError(meta.propertyType, grouping) : null
  const alreadyAdded = Boolean(
    meta && draft.dimensions.some(d => d.kind === 'PROPERTY' && d.propertyName === meta.propertyName),
  )
  const disabled = !meta || propCount >= MAX_PORTRAIT_PROPERTY_DIMENSIONS || Boolean(groupingError) || alreadyAdded

  const options = propertyList
    .filter(p => p.propertyName !== 'user_id' && !p.typeConflict)
    .map(p => ({ value: p.propertyName, label: p.propertyName }))

  const handleAdd = () => {
    if (!meta || disabled) return
    const dim: IPortraitPropertyDimension = {
      id: createDimId('prop'),
      kind: 'PROPERTY',
      ...(titleInput.trim() ? { title: titleInput.trim() } : {}),
      propertyName: meta.propertyName,
      propertyType: meta.propertyType,
      numericMode: isNumeric ? (grouping.numericMode || 'DEFAULT') : 'DISCRETE',
      ...(isNumeric && grouping.numericMode === 'CUSTOM'
        ? { numericBuckets: (grouping.numericBuckets || []).map(b => ({ ...b })) }
        : {}),
      ...(meta.propertyType === MetaPropertyType.DATE ? { dateGranularity: grouping.dateGranularity || 'NONE' } : {}),
      ...(profileAsOf ? { profileAsOf } : {}),
      display: createDefaultDisplay('PROPERTY'),
    }
    dispatch.userPortraitAnalysisModel.addDimensions([dim])
    message.success('已添加画像信息，点击“查询”后更新结果')
    setPropertyName(undefined)
    setGrouping({ numericMode: 'DEFAULT', dateGranularity: 'NONE' })
    setTitleInput('')
    setProfileAsOf(undefined)
  }

  return (
    <div className={styles.formContainer}>
      <div className={styles.formRow}>
        <span className={styles.fieldLabel}>用户属性</span>
        <Select
          showSearch
          optionFilterProp="label"
          style={{ width: 280 }}
          placeholder="请选择用户属性"
          aria-label="用户属性"
          loading={propertyListLoading}
          value={propertyName}
          options={options}
          onChange={v => {
            setPropertyName(v)
            setGrouping({ numericMode: 'DEFAULT', dateGranularity: 'NONE' })
          }}
        />
      </div>
      <div className={styles.formRow}>
        <span className={styles.fieldLabel}>画像名称</span>
        <Input
          style={{ width: 280 }}
          placeholder={meta ? `默认：${meta.propertyName}` : '选填，默认使用属性名'}
          aria-label="画像名称"
          maxLength={100}
          value={titleInput}
          onChange={e => setTitleInput(e.target.value)}
        />
      </div>
      {meta ? (
        <div className={styles.fieldBlock}>
          <GroupingEditor
            propertyType={meta.propertyType}
            value={grouping}
            onChange={patch => setGrouping(prev => ({ ...prev, ...patch }))}
          />
        </div>
      ) : null}
      <div className={styles.fieldBlock}>
        <span className={styles.fieldLabel}>属性快照日期覆盖</span>
        <DatePicker
          allowClear
          placeholder="留空则使用全局属性快照日期"
          aria-label="属性快照日期覆盖"
          value={profileAsOf && dayjs(profileAsOf).isValid() ? dayjs(profileAsOf) : null}
          disabledDate={current => Boolean(current && current.format('YYYY-MM-DD') > dayjs().format('YYYY-MM-DD'))}
          onChange={d => setProfileAsOf(d ? d.format('YYYY-MM-DD') : undefined)}
        />
        <div className={styles.hint}>留空则使用全局属性快照日期；仅作用于当前单个属性分布维度</div>
      </div>
      {alreadyAdded ? <div className={styles.errorText}>该属性已添加过画像分布，同一属性不可重复添加</div> : null}
      <Space wrap size={12}>
        <Button type="primary" htmlType="button" disabled={disabled} onClick={handleAdd}>
          添加该维度
        </Button>
        <span className={styles.hint}>已添加 {propCount} / {MAX_PORTRAIT_PROPERTY_DIMENSIONS} 个属性分布</span>
      </Space>
    </div>
  )
}

export default PropertyDimForm
