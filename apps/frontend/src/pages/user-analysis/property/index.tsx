import React, { useEffect } from 'react'
import { useDispatch } from 'react-redux'
import { useModel, useQuery, useRouter } from '@/hooks'
import { Dispatch } from '@/store/storeContext'
import DataAnalysisHeader from '@pages/data-analysis/components/DataAnalysisHeader'
import DataFilterConfigArea from './components/DataFilterConfigArea'
import PropertyResult from './components/PropertyResult'
import { IQuery, IUserPropertyAnalysisState } from './type'
import * as styles from './styles.module.scss'

function UserPropertyAnalysis() {
  const dispatch = useDispatch<Dispatch>()
  const { refresh } = useRouter()
  const query = useQuery<Partial<IQuery>>()
  const { updateTime, querySnapshot } = useModel<IUserPropertyAnalysisState>('userPropertyAnalysisModel')

  useEffect(() => {
    void dispatch.userPropertyAnalysisModel.loadPropertyList()
    if (!query.metric) {
      refresh(querySnapshot || { metric: { type: 'USER_COUNT' }, filters: [], dimensions: [] }, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className={styles.container}>
      <DataAnalysisHeader title="属性分析" updateTime={updateTime} guidePath="/guide/user-analysis/property" />
      <div className={styles.scopeNote}>
        仅统计成功上报过用户属性的业务用户，与事件分析中的任意事件用户数可能不同。没有默认接入时间，请通过日期类型用户属性记录。
      </div>
      <DataFilterConfigArea />
      <PropertyResult />
    </div>
  )
}

export default UserPropertyAnalysis
