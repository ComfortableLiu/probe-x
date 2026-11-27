import React, { memo } from 'react'
import { Button, Space, message } from 'antd'
import { useDispatch } from 'react-redux'
import { useModel, useQuery, useRouter } from '@/hooks'
import { Dispatch } from '@/store/storeContext'
import DataFilterConfigAreaItem from '@pages/data-analysis/components/DataFilterConfigAreaItem'
import FilterSelector from '@pages/data-analysis/components/FilterSelector'
import { MetaPropertyType } from '@probe-x/shared-types/src'
import { IQuery, IUserPropertyAnalysisState } from '../../type'
import { normalizeUserPropertyQuery } from '../../utils'
import MetricSelector from '../MetricSelector'
import UserDimensionSelector from '../UserDimensionSelector'
import * as styles from '../../styles.module.scss'

function DataFilterConfigArea() {
  const dispatch = useDispatch<Dispatch>()
  const { refresh } = useRouter()
  const rawQuery = useQuery<Partial<IQuery>>()
  const query = normalizeUserPropertyQuery(rawQuery)
  const { propertyList, propertyListLoading, loading } = useModel<IUserPropertyAnalysisState>('userPropertyAnalysisModel')

  const update = (patch: Partial<IQuery>) => refresh(patch, true)
  const submit = async () => {
    const error = await dispatch.userPropertyAnalysisModel.checkQueryParams()
    if (error) {
      message.error(error)
      return
    }
    await dispatch.userPropertyAnalysisModel.submitQuery()
  }

  return (
    <search>
      <form
        className={styles.filterForm}
        aria-label="属性分析筛选"
        onSubmit={event => {
          event.preventDefault()
          void submit()
        }}
      >
        <DataFilterConfigAreaItem
          title="分析指标"
          content={<MetricSelector value={query.metric} propertyList={propertyList} loading={propertyListLoading} onChange={metric => update({ metric })} />}
        />
        <DataFilterConfigAreaItem
          title="用户筛选"
          content={(
            <Space direction="vertical" align="start">
              <FilterSelector
                value={query.filters}
                propertyList={propertyList}
                onChange={filters => update({ filters })}
              />
              <Button
                htmlType="button"
                type="dashed"
                disabled={!propertyList.length}
                onClick={() => {
                  const property = propertyList.find(item => !item.typeConflict)
                  if (!property) return
                  update({
                    filters: [...(query.filters || []), {
                      propertyName: property.propertyName,
                      propertyType: property.propertyType || MetaPropertyType.STRING,
                      compareType: 'EQUAL',
                      propertyValue: '',
                    }],
                  })
                }}
              >
                添加筛选条件
              </Button>
            </Space>
          )}
        />
        <DataFilterConfigAreaItem
          title="分组维度"
          content={<UserDimensionSelector value={query.dimensions} propertyList={propertyList} loading={propertyListLoading} onChange={dimensions => update({ dimensions })} />}
        />
        <Space className={styles.actions}>
          <Button type="primary" htmlType="submit" loading={loading}>查询</Button>
          <Button htmlType="button" onClick={() => refresh({ metric: { type: 'USER_COUNT' }, filters: [], dimensions: [] })}>重置</Button>
        </Space>
      </form>
    </search>
  )
}

export default memo(DataFilterConfigArea)
