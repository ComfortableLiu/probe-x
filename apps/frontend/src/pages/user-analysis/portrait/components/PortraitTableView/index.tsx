import React from 'react'
import { Alert, Button, Table, Tag, Tooltip, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useDispatch } from 'react-redux'
import type {
  IPortraitBucketDef,
  IPortraitDimensionResult,
  PortraitDimensionConfig,
} from '@probe-x/shared-types/src'
import { useModel } from '@/hooks'
import type { Dispatch } from '@/store/storeContext'
import type { ICardViewModel, ISelectedBucketRow, IUserPortraitAnalysisState } from '../../type'
import { canAddFeatureForBucket, featureFromBucket, formatPercent, formatTgi } from '../../utils'
import * as styles from './styles.module.scss'

export interface IPortraitTableViewProps {
  viewModel: ICardViewModel
  tgiEnabled: boolean
  queryDimension?: PortraitDimensionConfig
  dimensionResult: IPortraitDimensionResult
}

function findCrossBuckets(
  dimensionResult: IPortraitDimensionResult,
  comboKey: string,
): { rowBucket?: IPortraitBucketDef; columnBucket?: IPortraitBucketDef } {
  const rowBuckets = dimensionResult.rowBuckets || []
  const columnBuckets = dimensionResult.columnBuckets || []
  for (const rb of rowBuckets) {
    for (const cb of columnBuckets) {
      if (rb.key + '::' + cb.key === comboKey) {
        return { rowBucket: rb, columnBucket: cb }
      }
    }
  }
  return {}
}

function PortraitTableView(props: IPortraitTableViewProps) {
  const { viewModel, tgiEnabled, queryDimension, dimensionResult } = props
  const dispatch = useDispatch<Dispatch>()
  const { features } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')

  const handleAddRow = (
    row: ISelectedBucketRow,
    rowBucket?: IPortraitBucketDef,
    columnBucket?: IPortraitBucketDef,
  ) => {
    if (!queryDimension) return
    try {
      const feature = featureFromBucket({
        dimension: queryDimension,
        bucket: queryDimension.kind === 'CROSS' ? undefined : row.bucket,
        rowBucket,
        columnBucket,
        dimensionResult,
      })
      if (features.some(f => f.featureKey === feature.featureKey)) {
        message.info('该特征已在特征组合中')
        return
      }
      dispatch.userPortraitAnalysisModel.addFeature(feature)
      message.success('已添加至特征组合')
    } catch (err) {
      message.warning((err as Error)?.message || '无法添加该特征')
    }
  }

  const columns: ColumnsType<ISelectedBucketRow> = [
    {
      title: viewModel.kind === 'CROSS' ? '属性组合' : '分组值',
      key: 'bucketLabel',
      fixed: 'left',
      width: 200,
      render: (_: unknown, row: ISelectedBucketRow) => (
        <span>
          {row.bucket.label}
          {row.isSyntheticOther ? (
            <Tooltip title="其余未展示分组的合计">
              <Tag style={{ marginLeft: 4 }}>合计</Tag>
            </Tooltip>
          ) : null}
        </span>
      ),
    },
  ]

  const hasTriggeredSeries = dimensionResult.series.some(s => s.triggeredUsers !== undefined)
  const hasBaselineLowSample = Boolean(tgiEnabled && dimensionResult.baselineSummary?.lowSample)
  const hasCrowdLowSample = dimensionResult.series.some(s => s.lowSample)

  for (const crowd of viewModel.crowds) {
    columns.push({
      title: `${crowd.name}·人数`,
      key: `count_${crowd.crowdId}`,
      width: 130,
      align: 'right',
      render: (_: unknown, row: ISelectedBucketRow) => {
        const m = row.metrics[crowd.crowdId]
        return m ? Number(m.count || 0).toLocaleString() : '-'
      },
    })
    columns.push({
      title: `${crowd.name}·占比`,
      key: `ratio_${crowd.crowdId}`,
      width: 120,
      align: 'right',
      render: (_: unknown, row: ISelectedBucketRow) => {
        const m = row.metrics[crowd.crowdId]
        if (!m) return formatPercent(m?.ratio)
        const s = dimensionResult.series.find(item => item.crowdId === crowd.crowdId)
        const sampled = s?.sampledUsers || 0
        const showCrowdRatio = m.crowdRatio !== undefined || hasTriggeredSeries || s?.triggeredUsers !== undefined
        return (
          <Tooltip
            title={(
              <div>
                <div>{`占分母比例：${formatPercent(m.ratio)}`}</div>
                {showCrowdRatio ? <div>{`占人群总人数：${formatPercent(sampled > 0 ? Number(m.count || 0) / sampled : 0)}`}</div> : null}
              </div>
            )}
          >
            <span style={{ cursor: 'help' }}>{formatPercent(m.ratio)}</span>
          </Tooltip>
        )
      },
    })
    if (tgiEnabled) {
      columns.push({
        title: `${crowd.name}·TGI`,
        key: `tgi_${crowd.crowdId}`,
        width: 120,
        align: 'right',
        render: (_: unknown, row: ISelectedBucketRow) => {
          const tgi = row.metrics[crowd.crowdId]?.tgi
          const cls = typeof tgi === 'number' ? (tgi > 100 ? styles.tgiHigh : tgi < 100 ? styles.tgiLow : undefined) : undefined
          return <span className={cls}>{formatTgi(tgi)}</span>
        },
      })
    }
  }

  if (queryDimension) {
    columns.push({
      title: '特征',
      key: 'featureAction',
      fixed: 'right',
      width: 110,
      render: (_: unknown, row: ISelectedBucketRow) => {
        let rowBucket: IPortraitBucketDef | undefined
        let columnBucket: IPortraitBucketDef | undefined
        let check: { allowed: boolean; reason?: string }
        if (queryDimension.kind === 'CROSS') {
          const found = findCrossBuckets(dimensionResult, row.bucket.key)
          rowBucket = found.rowBucket
          columnBucket = found.columnBucket
          check = !rowBucket || !columnBucket
            ? { allowed: false, reason: '无法定位该组合分组' }
            : canAddFeatureForBucket({ dimension: queryDimension, rowBucket, columnBucket })
        } else {
          check = canAddFeatureForBucket({ dimension: queryDimension, bucket: row.bucket })
        }
        return (
          <Tooltip title={!check.allowed ? check.reason : '添加到特征组合'}>
            <Button
              type="link"
              size="small"
              htmlType="button"
              disabled={!check.allowed}
              onClick={() => handleAddRow(row, rowBucket, columnBucket)}
            >
              + 特征
            </Button>
          </Tooltip>
        )
      },
    })
  }

  return (
    <div className={styles.container}>
      <div className={styles.baseHint}>
        占比分母：{viewModel.ratioBaseLabel || '人群总人数'}
        {hasBaselineLowSample ? (
          <Tooltip title="基准人群有效分母小于 30，TGI 指数波动较大">
            <Tag color="orange" style={{ marginLeft: 8 }}>基准低样本</Tag>
          </Tooltip>
        ) : null}
        {hasCrowdLowSample ? (
          <Tooltip title="人群有效分母小于 30（FIRST/LAST 为触发人数），占比波动较大">
            <Tag color="orange" style={{ marginLeft: 4 }}>人群低样本</Tag>
          </Tooltip>
        ) : null}
      </div>
      {viewModel.ratiosMayExceedTotal ? (
        <Alert
          type="info"
          banner
          showIcon
          className={styles.banner}
          message={`占比分母：${viewModel.ratioBaseLabel || '人群总人数'}（触达分布各组占比之和可能超过 100%）`}
        />
      ) : null}
      <div className={styles.tableWrap} role="region" aria-label={`${viewModel.title}数据表`} tabIndex={0}>
        <Table<ISelectedBucketRow>
          size="small"
          columns={columns}
          dataSource={viewModel.rows}
          rowKey={(r: ISelectedBucketRow) => r.bucket.key}
          pagination={false}
          scroll={{ x: 'max-content' }}
        />
      </div>
    </div>
  )
}

export default PortraitTableView
