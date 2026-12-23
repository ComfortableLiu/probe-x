import React, { useEffect, useState } from 'react'
import { Button, Modal, Space, Tabs, Tag } from 'antd'
import { useDispatch } from 'react-redux'
import {
  MAX_PORTRAIT_BEHAVIOR_DIMENSIONS,
  MAX_PORTRAIT_CROSS_DIMENSIONS,
  MAX_PORTRAIT_PROPERTY_DIMENSIONS,
} from '@probe-x/shared-types/src'
import { useModel } from '@/hooks'
import type { IPointState } from '@/store/models/point/type'
import type { Dispatch } from '@/store/storeContext'
import type { IUserPortraitAnalysisState } from '../../type'
import PropertyDimForm from './PropertyDimForm'
import CrossDimForm from './CrossDimForm'
import BehaviorDimForm from './BehaviorDimForm'
import * as styles from './styles.module.scss'

export interface IAddDimensionModalProps {
  open: boolean
  onCancel: () => void
}

type TabKey = 'PROPERTY' | 'CROSS' | 'BEHAVIOR'

function AddDimensionModal(props: IAddDimensionModalProps) {
  const { open, onCancel } = props
  const dispatch = useDispatch<Dispatch>()
  const { draft, propertyList, propertyListLoading } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const { eventList: pointEventList, propertyList: eventPropertyList } = useModel<IPointState>('pointModel')
  const [activeKey, setActiveKey] = useState<TabKey>('PROPERTY')

  useEffect(() => {
    if (!open) return
    if (!pointEventList.length || !eventPropertyList.length) {
      void dispatch.userPortraitAnalysisModel.loadPointMeta()
    }
    if (!propertyList.length) {
      void dispatch.userPortraitAnalysisModel.loadPropertyList()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const propCount = draft.dimensions.filter(d => d.kind === 'PROPERTY').length
  const crossCount = draft.dimensions.filter(d => d.kind === 'CROSS').length
  const behaviorCount = draft.dimensions.filter(d => d.kind === 'BEHAVIOR').length

  return (
    <Modal
      width={820}
      title="添加画像信息"
      open={open}
      onCancel={onCancel}
      destroyOnClose
      footer={(
        <Button htmlType="button" onClick={onCancel}>
          完成
        </Button>
      )}
    >
      <div className={styles.modalBody}>
        <div className={styles.progressBar}>
          <Space wrap size={8}>
            <Tag color={propCount >= MAX_PORTRAIT_PROPERTY_DIMENSIONS ? 'red' : 'blue'}>
              标签/属性分布：{propCount} / {MAX_PORTRAIT_PROPERTY_DIMENSIONS}
            </Tag>
            <Tag color={crossCount >= MAX_PORTRAIT_CROSS_DIMENSIONS ? 'red' : 'blue'}>
              属性交叉分布：{crossCount} / {MAX_PORTRAIT_CROSS_DIMENSIONS}
            </Tag>
            <Tag color={behaviorCount >= MAX_PORTRAIT_BEHAVIOR_DIMENSIONS ? 'red' : 'blue'}>
              用户行为分布：{behaviorCount} / {MAX_PORTRAIT_BEHAVIOR_DIMENSIONS}
            </Tag>
          </Space>
        </div>
        <Tabs
          activeKey={activeKey}
          onChange={key => setActiveKey(key as TabKey)}
          items={[
            {
              key: 'PROPERTY',
              label: '标签/属性分布',
              children: <PropertyDimForm propertyList={propertyList} propertyListLoading={propertyListLoading} />,
            },
            {
              key: 'CROSS',
              label: '属性交叉分布',
              children: <CrossDimForm propertyList={propertyList} propertyListLoading={propertyListLoading} />,
            },
            {
              key: 'BEHAVIOR',
              label: '用户行为分布',
              children: <BehaviorDimForm eventList={pointEventList} eventPropertyList={eventPropertyList} />,
            },
          ]}
        />
      </div>
    </Modal>
  )
}

export default AddDimensionModal
