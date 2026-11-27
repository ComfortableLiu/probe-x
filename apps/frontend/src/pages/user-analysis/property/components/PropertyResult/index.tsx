import React, { memo, useEffect, useMemo, useState } from 'react'
import { Alert, Empty, TablePaginationConfig } from 'antd'
import type { EChartsOption } from 'echarts'
import ChartContainer from '@components/ChartContainer'
import MetricCard from '@components/MetricCard'
import TableComponent from '@components/TableComponent'
import { useModel } from '@/hooks'
import { USER_PROPERTY_METRIC_ALIAS, userPropertyDimensionAlias } from '@probe-x/shared-types/src'
import { IUserPropertyAnalysisState } from '../../type'
import {
  buildUserPropertyChartModel,
  formatDimensionValue,
  formatMetricValue,
  getUserPropertyMetricLabel,
} from '../../utils'
import * as styles from '../../styles.module.scss'

function PropertyResult() {
  const { data, querySnapshot, loading } = useModel<IUserPropertyAnalysisState>('userPropertyAnalysisModel')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  useEffect(() => setPage(1), [querySnapshot])

  const chartModel = useMemo(() => {
    if (!data || !querySnapshot || querySnapshot.dimensions.length !== 1) return null
    return buildUserPropertyChartModel(data, querySnapshot)
  }, [data, querySnapshot])

  const chartOption = useMemo<EChartsOption | null>(() => {
    if (!chartModel || chartModel.hasUnsafeValues || !data?.rows.length || !querySnapshot) return null
    return {
      xAxis: { type: 'category', data: chartModel.xValues },
      yAxis: { type: 'value' },
      tooltip: { trigger: 'axis' },
      series: [{
        name: getUserPropertyMetricLabel(querySnapshot.metric),
        type: chartModel.type,
        data: chartModel.yValues,
        connectNulls: false,
      }],
    }
  }, [chartModel, data, querySnapshot])

  if (!data || !querySnapshot) {
    return <Empty description="配置分析条件后，点击查询查看结果" />
  }

  if (querySnapshot.dimensions.length === 0) {
    return (
      <MetricCard
        title={getUserPropertyMetricLabel(querySnapshot.metric)}
        value={formatMetricValue(data.summary[USER_PROPERTY_METRIC_ALIAS])}
        loading={loading}
      />
    )
  }

  const columns = [
    ...querySnapshot.dimensions.map((dimension, index) => ({
      title: dimension.propertyName,
      dataIndex: userPropertyDimensionAlias(index),
      key: userPropertyDimensionAlias(index),
      render: formatDimensionValue,
    })),
    {
      title: getUserPropertyMetricLabel(querySnapshot.metric),
      dataIndex: USER_PROPERTY_METRIC_ALIAS,
      key: USER_PROPERTY_METRIC_ALIAS,
      render: formatMetricValue,
    },
  ]
  const dataSource = data.rows.map((row, index) => ({ ...row, key: index }))

  return (
    <div className={styles.result}>
      {querySnapshot.dimensions.length === 1 && (
        <div>
          <div className={styles.resultTitle}>{chartModel?.type === 'line' ? '变化趋势' : '分布情况'}</div>
          {chartModel?.hasUnsafeValues && <Alert type="warning" showIcon message="部分指标超出安全图表精度，请查看下方表格的原始值。" />}
          <ChartContainer option={chartOption} loading={loading} emptyText="暂无可绘制的数据" />
        </div>
      )}
      {data.truncated && <Alert type="warning" showIcon message="分组结果超过 1000 行，仅展示前 1000 行；请增加筛选条件缩小范围。" />}
      <div className={styles.resultTitle}>明细数据</div>
      <div className={styles.tableRegion} role="region" aria-label="属性分析结果表格" tabIndex={0}>
        <TableComponent
          dataSource={dataSource}
          columns={columns}
          loading={loading}
          paginationData={{ total: dataSource.length, current: page, pageSize }}
          onPaginationChange={(pagination: TablePaginationConfig) => {
            setPage(pagination.current || 1)
            setPageSize(pagination.pageSize || 20)
          }}
        />
      </div>
      <div className={styles.summary}>
        整体{getUserPropertyMetricLabel(querySnapshot.metric)}：{formatMetricValue(data.summary[USER_PROPERTY_METRIC_ALIAS])}
      </div>
    </div>
  )
}

export default memo(PropertyResult)
