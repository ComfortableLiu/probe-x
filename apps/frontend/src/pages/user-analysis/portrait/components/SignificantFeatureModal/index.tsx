import React, { useCallback, useMemo, useState } from 'react'
import { Alert, Button, Empty, InputNumber, Modal, Space, Table, Tag, Tooltip, message, theme } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import type { EChartsOption } from 'echarts'
import { useDispatch } from 'react-redux'
import type { IPortraitFeature } from '@probe-x/shared-types/src'
import ChartContainer from '@components/ChartContainer'
import { useModel } from '@/hooks'
import type { Dispatch } from '@/store/storeContext'
import type { ISignificantFeatureItem, IUserPortraitAnalysisState } from '../../type'
import {
  canAddFeatureForBucket,
  computeScatterQuadrantLines,
  featureFromBucket,
  formatPercent,
  formatTgi,
  getSignificantFeatures,
} from '../../utils'
import * as styles from './styles.module.scss'

export interface ISignificantFeatureModalProps {
  open: boolean
  onCancel: () => void
}

interface IItemFeatureStatus {
  added: boolean
  canAdd: boolean
  reason?: string
  feature?: IPortraitFeature
}

const QUADRANT_ITEMS = [
  {
    title: '高占比 · 高 TGI（右上象限）',
    desc: '核心显著特征，覆盖广且相较基准突出，建议重点关注。',
  },
  {
    title: '低占比 · 高 TGI（左上象限）',
    desc: '高显著小众特征，体量虽小但特征突出，适合圈选细分人群深入分析。',
  },
  {
    title: '低占比 · 低 TGI（左下象限）',
    desc: '低显著特征，占比和相对强度都较低。',
  },
  {
    title: '高占比 · 低 TGI（右下象限）',
    desc: '高覆盖但相对基准不显著（如大盘男女 7:3，目标人群 6:4，占比高不代表特征独特）。',
  },
]

function SignificantFeatureContent() {
  const dispatch = useDispatch<Dispatch>()
  const { token } = theme.useToken()
  const { result, queryDraftSnapshot, draft, features } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const [minRatioPercent, setMinRatioPercent] = useState<number>(0.1)
  const [minCount, setMinCount] = useState<number>(10)

  const tgiReady = Boolean(result && result.tgiEnabled)
  const dimensions = queryDraftSnapshot?.dimensions || draft.dimensions
  const targetCrowdId = result?.crowdSummaries.find(c => c.role === 'TARGET')?.crowdId

  const allItems = useMemo<ISignificantFeatureItem[]>(() => {
    if (!result || !result.tgiEnabled) return []
    return getSignificantFeatures(result.results, dimensions, targetCrowdId, {
      minTargetRatio: minRatioPercent / 100,
      minCount,
    })
  }, [result, dimensions, targetCrowdId, minRatioPercent, minCount])

  const statusMap = useMemo(() => {
    const map = new Map<string, IItemFeatureStatus>()
    for (const item of allItems) {
      const check = canAddFeatureForBucket({
        dimension: item.dimension,
        bucket: item.bucket,
        rowBucket: item.rowBucket,
        columnBucket: item.columnBucket,
      })
      const allowed = Boolean(item.canAdd) && check.allowed
      if (!allowed) {
        map.set(item.featureKey, {
          added: false,
          canAdd: false,
          reason: item.addDisabledReason || check.reason || '该分组不支持添加至特征组合',
        })
        continue
      }
      try {
        const feature = featureFromBucket({
          dimension: item.dimension,
          bucket: item.bucket,
          rowBucket: item.rowBucket,
          columnBucket: item.columnBucket,
          dimensionResult: item.dimensionResult,
          ...(targetCrowdId ? { crowdId: targetCrowdId } : {}),
        })
        const added = features.some(f => f.featureKey === feature.featureKey)
        map.set(item.featureKey, { added, canAdd: true, feature })
      } catch (err) {
        map.set(item.featureKey, {
          added: false,
          canAdd: false,
          reason: (err as Error)?.message || '该特征缺少有效 TGI，无法添加',
        })
      }
    }
    return map
  }, [allItems, features, targetCrowdId])

  const handleAddFeature = useCallback((item: ISignificantFeatureItem, fromScatter: boolean) => {
    try {
      const status = statusMap.get(item.featureKey)
      if (!item.canAdd || !status?.canAdd || !status.feature) {
        message.info(status?.reason || item.addDisabledReason || '该分组不支持一键添加至特征组合')
        return
      }
      if (status.added) {
        if (!fromScatter) message.info('该特征已在特征组合中')
        return
      }
      dispatch.userPortraitAnalysisModel.addFeature(status.feature)
      message.success('已添加至特征组合')
    } catch (err) {
      message.warning((err as Error)?.message || '添加特征失败')
    }
  }, [dispatch, statusMap])

  const scatterItems = useMemo(() => allItems.slice(0, 500), [allItems])
  const lines = useMemo(() => computeScatterQuadrantLines(scatterItems), [scatterItems])

  const scatterOption = useMemo<EChartsOption>(() => {
    const xMean = lines.xMeanRatio
    const maxX = scatterItems.length > 0
      ? Math.max(xMean * 1.5, ...scatterItems.map(i => i.ratio), 0.05)
      : 0.05
    const maxY = scatterItems.length > 0 ? Math.max(150, ...scatterItems.map(i => i.tgi)) : 150
    return {
      tooltip: {
        trigger: 'item',
        formatter: (p: any) => {
          const idx = typeof p?.dataIndex === 'number' ? p.dataIndex : -1
          const item = scatterItems[idx]
          if (!item) return ''
          const st = statusMap.get(item.featureKey)
          const actionTip = st?.added
            ? '已在特征组合中'
            : st?.canAdd
              ? '点击可添加至特征组合'
              : (st?.reason || '不支持一键添加')
          return `${item.title}<br/>用户占比：${formatPercent(item.ratio)}<br/>TGI：${formatTgi(item.tgi)}<br/>人数：${Number(item.count).toLocaleString()}<br/>（${actionTip}）`
        },
      },
      grid: { left: 64, right: 40, top: 40, bottom: 56 },
      xAxis: {
        type: 'value',
        name: '用户占比',
        axisLabel: { formatter: (v: number) => `${Number((v * 100).toFixed(1))}%` },
        min: 0,
        max: maxX,
      },
      yAxis: { type: 'value', name: 'TGI', min: 0 },
      series: [{
        type: 'scatter',
        symbolSize: 12,
        data: scatterItems.map(i => [i.ratio, i.tgi]),
        itemStyle: { color: token.colorPrimary, opacity: 0.85 },
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: '#8c8c8c' },
          label: { show: true, fontSize: 11, color: '#666666' },
          data: [
            [{ coord: [0, lines.tgiLine], name: `TGI=${lines.tgiLine}` }, { coord: [maxX, lines.tgiLine] }],
            [{ coord: [xMean, 0], name: `平均占比 ${(xMean * 100).toFixed(2)}%` }, { coord: [xMean, maxY] }],
          ] as any,
        },
      }],
    }
  }, [scatterItems, lines, token.colorPrimary, statusMap])

  const scatterEvents = useMemo(() => ({
    click: (params: unknown) => {
      const idx = (params as { dataIndex?: number })?.dataIndex
      if (typeof idx === 'number' && scatterItems[idx]) {
        handleAddFeature(scatterItems[idx], true)
      }
    },
  }), [scatterItems, handleAddFeature])

  if (!tgiReady || !result) {
    return (
      <Alert
        type="info"
        showIcon
        message="请先在“更多配置”中开启 TGI 并执行查询后再查看显著特征分析"
      />
    )
  }

  const columns: ColumnsType<ISignificantFeatureItem> = [
    {
      title: '排名',
      key: 'rank',
      width: 64,
      render: (_: unknown, __: ISignificantFeatureItem, index: number) => index + 1,
    },
    {
      title: '特征',
      dataIndex: 'title',
      key: 'title',
      render: (text: string) => <span className={styles.featureTitle}>{text}</span>,
    },
    {
      title: '目标占比',
      key: 'ratio',
      width: 110,
      align: 'right',
      render: (_: unknown, r: ISignificantFeatureItem) => formatPercent(r.ratio),
    },
    {
      title: '基准占比',
      key: 'baselineRatio',
      width: 110,
      align: 'right',
      render: (_: unknown, r: ISignificantFeatureItem) => (r.baselineRatio !== undefined ? formatPercent(r.baselineRatio) : '-'),
    },
    {
      title: 'TGI',
      key: 'tgi',
      width: 100,
      align: 'right',
      render: (_: unknown, r: ISignificantFeatureItem) => (
        <Tag color={r.tgi > 100 ? 'green' : r.tgi < 100 ? 'blue' : undefined}>{formatTgi(r.tgi)}</Tag>
      ),
    },
    {
      title: '人数',
      key: 'count',
      width: 100,
      align: 'right',
      render: (_: unknown, r: ISignificantFeatureItem) => Number(r.count || 0).toLocaleString(),
    },
    {
      title: '操作',
      key: 'action',
      width: 140,
      render: (_: unknown, item: ISignificantFeatureItem) => {
        const st = statusMap.get(item.featureKey)
        if (st?.added) {
          return (
            <Tooltip title="该特征已在特征组合中">
              <Button type="link" size="small" htmlType="button" disabled>
                已添加
              </Button>
            </Tooltip>
          )
        }
        const allowed = item.canAdd && Boolean(st?.canAdd)
        const reason = st?.reason || item.addDisabledReason || '该分组不支持添加至特征组合'
        return (
          <Tooltip title={!allowed ? reason : '添加到特征组合'}>
            <Button
              type="link"
              size="small"
              htmlType="button"
              disabled={!allowed}
              onClick={() => handleAddFeature(item, false)}
            >
              添加至特征组合
            </Button>
          </Tooltip>
        )
      },
    },
  ]

  return (
    <div className={styles.container}>
      <div className={styles.toolbar}>
        <Space wrap size={16}>
          <Space size={8}>
            <span className={styles.label}>最低目标占比(%)</span>
            <InputNumber
              aria-label="最低目标占比百分比"
              min={0}
              max={100}
              step={0.1}
              value={minRatioPercent}
              onChange={v => setMinRatioPercent(typeof v === 'number' && Number.isFinite(v) ? v : 0)}
            />
          </Space>
          <Space size={8}>
            <span className={styles.label}>最低人数</span>
            <InputNumber
              aria-label="最低人数"
              min={1}
              precision={0}
              value={minCount}
              onChange={v => setMinCount(typeof v === 'number' && Number.isFinite(v) ? Math.max(1, Math.floor(v)) : 1)}
            />
          </Space>
        </Space>
        <span className={styles.hint}>已选特征组合：{features.length} 个（可在右上角「特征组合」中查看）</span>
      </div>

      <div className={styles.section}>
        <div className={styles.sectionTitle}>显著特征 Top 10</div>
        {allItems.length === 0 ? (
          <Empty description="当前过滤条件下暂无显著特征，可适当调低最低目标占比或最低人数" />
        ) : (
          <div role="region" aria-label="显著特征 Top 10 数据表" tabIndex={0} className={styles.tableWrap}>
            <Table<ISignificantFeatureItem>
              size="small"
              columns={columns}
              dataSource={allItems.slice(0, 10)}
              rowKey={(r: ISignificantFeatureItem) => r.featureKey}
              pagination={false}
              scroll={{ x: 900 }}
            />
          </div>
        )}
      </div>

      <div className={styles.section}>
        <div className={styles.sectionHeader}>
          <span className={styles.sectionTitle}>特征概览（占比 × TGI 散点）</span>
          {allItems.length > 500 ? (
            <span className={styles.hint}>共 {allItems.length} 个显著特征，散点仅绘前 500 个点；Top 10 表格不受此限</span>
          ) : null}
        </div>
        {scatterItems.length === 0 ? (
          <Empty description="暂无可绘制的显著特征点" />
        ) : (
          <ChartContainer option={scatterOption} height={420} onEvents={scatterEvents} />
        )}
        <div className={styles.quadrantGrid}>
          {QUADRANT_ITEMS.map(q => (
            <div key={q.title} className={styles.quadrantCard}>
              <div className={styles.quadrantTitle}>{q.title}</div>
              <div className={styles.quadrantDesc}>{q.desc}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function SignificantFeatureModal(props: ISignificantFeatureModalProps) {
  const { open, onCancel } = props
  return (
    <Modal
      title="显著特征分析"
      width={1080}
      open={open}
      onCancel={onCancel}
      footer={(
        <Button htmlType="button" onClick={onCancel}>
          关闭
        </Button>
      )}
      destroyOnClose
    >
      {open ? <SignificantFeatureContent /> : null}
    </Modal>
  )
}

export default SignificantFeatureModal
