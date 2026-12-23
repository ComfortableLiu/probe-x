import React, { useState } from 'react'
import { Button, InputNumber, Select, Space, message } from 'antd'
import { useDispatch } from 'react-redux'
import {
  MAX_PORTRAIT_CROSS_AXIS_BUCKETS,
  MAX_PORTRAIT_CROSS_AXIS_LIMIT,
  MAX_PORTRAIT_CROSS_DIMENSIONS,
} from '@probe-x/shared-types/src'
import type { IPortraitCrossDimension, IUserPropertyListItem } from '@probe-x/shared-types/src'
import { useModel } from '@/hooks'
import type { Dispatch } from '@/store/storeContext'
import type { IUserPortraitAnalysisState } from '../../type'
import { createDefaultDisplay } from '../../utils'
import GroupingEditor, { buildValueGrouping, createDimId, getGroupingPreviewError } from './GroupingEditor'
import type { IGroupingEditorValue } from './GroupingEditor'
import * as styles from './styles.module.scss'

export interface ICrossDimFormProps {
  propertyList: IUserPropertyListItem[]
  propertyListLoading?: boolean
}

function CrossDimForm(props: ICrossDimFormProps) {
  const { propertyList, propertyListLoading } = props
  const dispatch = useDispatch<Dispatch>()
  const { draft } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const [rowName, setRowName] = useState<string | undefined>(undefined)
  const [colName, setColName] = useState<string | undefined>(undefined)
  const [rowGrouping, setRowGrouping] = useState<IGroupingEditorValue>({ numericMode: 'DEFAULT', dateGranularity: 'NONE' })
  const [colGrouping, setColGrouping] = useState<IGroupingEditorValue>({ numericMode: 'DEFAULT', dateGranularity: 'NONE' })
  const [crossAxisTopN, setCrossAxisTopN] = useState<number>(MAX_PORTRAIT_CROSS_AXIS_BUCKETS)

  const crossCount = draft.dimensions.filter(d => d.kind === 'CROSS').length
  const rowMeta = propertyList.find(p => p.propertyName === rowName)
  const colMeta = propertyList.find(p => p.propertyName === colName)
  const rowError = rowMeta ? getGroupingPreviewError(rowMeta.propertyType, rowGrouping) : null
  const colError = colMeta ? getGroupingPreviewError(colMeta.propertyType, colGrouping) : null
  const sameProperty = Boolean(rowMeta && colMeta && rowMeta.propertyName === colMeta.propertyName)
  const disabled = !rowMeta || !colMeta || sameProperty || crossCount >= MAX_PORTRAIT_CROSS_DIMENSIONS || Boolean(rowError) || Boolean(colError)

  const baseOptions = propertyList.filter(p => p.propertyName !== 'user_id' && !p.typeConflict)
  const rowOptions = baseOptions
    .filter(p => p.propertyName !== colName)
    .map(p => ({ value: p.propertyName, label: p.propertyName }))
  const colOptions = baseOptions
    .filter(p => p.propertyName !== rowName)
    .map(p => ({ value: p.propertyName, label: p.propertyName }))

  const handleAdd = () => {
    if (!rowMeta || !colMeta || disabled) return
    const dim: IPortraitCrossDimension = {
      id: createDimId('cross'),
      kind: 'CROSS',
      rowProperty: {
        propertyName: rowMeta.propertyName,
        ...buildValueGrouping(rowMeta.propertyType, rowGrouping),
      },
      columnProperty: {
        propertyName: colMeta.propertyName,
        ...buildValueGrouping(colMeta.propertyType, colGrouping),
      },
      crossAxisTopN,
      display: createDefaultDisplay('CROSS'),
    }
    dispatch.userPortraitAnalysisModel.addDimensions([dim])
    message.success('已添加属性交叉分布')
  }

  return (
    <div className={styles.formContainer}>
      <div className={styles.crossColumns}>
        <div className={styles.crossCard}>
          <div className={styles.cardTitle}>行分组属性（Y 轴）</div>
          <Select
            showSearch
            optionFilterProp="label"
            style={{ width: '100%' }}
            placeholder="选择行分组属性"
            aria-label="行分组属性"
            loading={propertyListLoading}
            value={rowName}
            options={rowOptions}
            onChange={v => {
              setRowName(v)
              setRowGrouping({ numericMode: 'DEFAULT', dateGranularity: 'NONE' })
            }}
          />
          {rowMeta ? (
            <GroupingEditor
              propertyType={rowMeta.propertyType}
              value={rowGrouping}
              onChange={patch => setRowGrouping(prev => ({ ...prev, ...patch }))}
            />
          ) : null}
        </div>
        <div className={styles.crossCard}>
          <div className={styles.cardTitle}>列分组属性（X 轴）</div>
          <Select
            showSearch
            optionFilterProp="label"
            style={{ width: '100%' }}
            placeholder="选择列分组属性"
            aria-label="列分组属性"
            loading={propertyListLoading}
            value={colName}
            options={colOptions}
            onChange={v => {
              setColName(v)
              setColGrouping({ numericMode: 'DEFAULT', dateGranularity: 'NONE' })
            }}
          />
          {colMeta ? (
            <GroupingEditor
              propertyType={colMeta.propertyType}
              value={colGrouping}
              onChange={patch => setColGrouping(prev => ({ ...prev, ...patch }))}
            />
          ) : null}
        </div>
      </div>
      {sameProperty ? <div className={styles.errorText}>行、列属性不能相同</div> : null}
      <div className={styles.formRow}>
        <span className={styles.fieldLabel}>每组最多展示分轴桶数</span>
        <InputNumber
          min={1}
          max={MAX_PORTRAIT_CROSS_AXIS_LIMIT}
          precision={0}
          style={{ width: 120 }}
          aria-label="每组最多展示分轴桶数"
          value={crossAxisTopN}
          onChange={v => {
            if (typeof v === 'number' && Number.isFinite(v) && v >= 1) {
              setCrossAxisTopN(Math.min(MAX_PORTRAIT_CROSS_AXIS_LIMIT, Math.floor(v)))
            }
          }}
        />
        <span className={styles.hint}>取值范围 1 ~ {MAX_PORTRAIT_CROSS_AXIS_LIMIT}</span>
      </div>
      <Space wrap size={12}>
        <Button type="primary" htmlType="button" disabled={disabled} onClick={handleAdd}>
          添加交叉分布
        </Button>
        <span className={styles.hint}>已添加 {crossCount} / {MAX_PORTRAIT_CROSS_DIMENSIONS} 个交叉分布</span>
      </Space>
    </div>
  )
}

export default CrossDimForm
