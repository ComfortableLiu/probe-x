import React, { useMemo, useState } from 'react'
import { Alert, Button, Segmented, Select, Space, Tag, Tooltip, message } from 'antd'
import type { EChartsOption } from 'echarts'
import type {
  IPortraitCardDisplayConfig,
  IPortraitDimensionResult,
  PortraitChartType,
  PortraitSortRule,
  PortraitViewMode,
} from '@probe-x/shared-types/src'
import ChartContainer from '@components/ChartContainer'
import { useModel } from '@/hooks'
import type { ICardViewModel, IUserPortraitAnalysisState } from '../../type'
import {
  buildCrossCellMapKey,
  buildCrossHeatmapOption,
  buildPortraitChartOption,
  createDefaultDisplay,
  formatPercent,
  formatTgi,
  selectCardViewModel,
} from '../../utils'
import { CHART_TYPE_OPTIONS, SORT_RULE_OPTIONS } from '../../constants'
import { buildCardExportOptions, downloadChartsToPng, downloadSingleChartOptionToPng } from '../../chart-export'
import PortraitTableView from '../PortraitTableView'
import * as styles from './styles.module.scss'

export interface IDimensionResultCardProps {
  dimensionResult: IPortraitDimensionResult
  display: IPortraitCardDisplayConfig
  tgiEnabled: boolean
  onDisplayChange: (patch: Partial<IPortraitCardDisplayConfig>) => void
}

type MatrixData = NonNullable<ICardViewModel['crossMatrix']>

interface ICrossHeatmapCellProps {
  crowdId: string
  crowdName: string
  crowdSize?: number
  matrix: MatrixData
  metricMode: 'RATIO' | 'TGI'
}

function CrossHeatmapCell(props: ICrossHeatmapCellProps) {
  const { crowdId, crowdName, crowdSize, matrix, metricMode } = props
  const useTgi = metricMode === 'TGI'

  const option = useMemo<EChartsOption>(() => {
    const data: Array<[number, number, number | null]> = []
    matrix.rows.forEach((row, ri) => {
      matrix.columns.forEach((col, ci) => {
        const cell = matrix.cells[buildCrossCellMapKey(crowdId, row.key, col.key)]
        const val = useTgi ? (cell?.tgi ?? null) : (cell?.ratio ?? 0)
        data.push([ci, ri, val])
      })
    })
    const base = buildCrossHeatmapOption({
      rows: matrix.rows.map(r => r.label),
      columns: matrix.columns.map(c => c.label),
      data,
      metricMode,
    })
    return {
      ...base,
      tooltip: {
        position: 'top',
        formatter: (p: any) => {
          const valArr = Array.isArray(p?.value) ? p.value : []
          const row = matrix.rows[Number(valArr[1])]
          const col = matrix.columns[Number(valArr[0])]
          if (!row || !col) return ''
          const cell = matrix.cells[buildCrossCellMapKey(crowdId, row.key, col.key)]
          const v = valArr[2]
          const tgiPart = useTgi ? `<br/>TGI：${formatTgi(typeof v === 'number' ? v : null)}` : ''
          return `${crowdName}<br/>${row.label} × ${col.label}<br/>占比：${formatPercent(cell?.ratio)}${tgiPart}`
        },
      },
    }
  }, [crowdId, crowdName, matrix, metricMode, useTgi])

  const isEmpty = matrix.rows.length === 0 || matrix.columns.length === 0

  return (
    <div className={styles.subChart}>
      <div className={styles.subTitle}>
        <span>{crowdName}</span>
        {crowdSize !== undefined ? (
          <span className={styles.subMeta}>人数 {Number(crowdSize).toLocaleString()}</span>
        ) : null}
      </div>
      <ChartContainer option={option} height={360} empty={isEmpty} emptyText="当前人群暂无交叉分组数据" />
    </div>
  )
}

interface ICrowdChartCellProps {
  viewModel: ICardViewModel
  crowdId: string
  crowdName: string
  crowdSize?: number
  triggeredUsers?: number
  sampledUsers?: number
  tgiEnabled: boolean
  metricMode: 'RATIO' | 'TGI'
}

function CrowdChartCell(props: ICrowdChartCellProps) {
  const { viewModel, crowdId, crowdName, crowdSize, triggeredUsers, sampledUsers, tgiEnabled, metricMode } = props
  const useTgi = tgiEnabled && metricMode === 'TGI'

  const option = useMemo<EChartsOption | null>(() => buildPortraitChartOption(viewModel, {
    showTgi: tgiEnabled,
    metricMode: useTgi ? 'TGI' : 'RATIO',
    onlyCrowdId: crowdId,
  }), [viewModel, tgiEnabled, useTgi, crowdId])

  const isPie = viewModel.effectiveChartType === 'DONUT' || viewModel.effectiveChartType === 'PIE'
  const isEmpty = useMemo(() => {
    if (viewModel.rows.length === 0) return true
    if (isPie) {
      return viewModel.rows.every(r => (r.metrics[crowdId]?.count || 0) === 0)
    }
    return false
  }, [viewModel.rows, isPie, crowdId])

  const sizeNode = triggeredUsers !== undefined
    ? (
      <Tooltip title={`该人群抽样后总人数：${Number(sampledUsers ?? crowdSize ?? 0).toLocaleString()}`}>
        <span>{`触发人数 ${Number(triggeredUsers).toLocaleString()}`}</span>
      </Tooltip>
    )
    : crowdSize !== undefined
      ? <span>{`人数 ${Number(crowdSize).toLocaleString()}`}</span>
      : null
  const showTgiBaseLineLabel = useTgi
    && (viewModel.effectiveChartType === 'COLUMN' || viewModel.effectiveChartType === 'BAR')
  const showHeatmapTgiLabel = useTgi && viewModel.effectiveChartType === 'HEATMAP'

  return (
    <div className={styles.subChart}>
      <div className={styles.subTitle}>
        <span>{crowdName}</span>
        <span className={styles.subMeta}>
          {sizeNode}
          {showTgiBaseLineLabel ? `${sizeNode ? ' · ' : ''}TGI 基准线 = 100` : ''}
          {showHeatmapTgiLabel ? `${sizeNode ? ' · ' : ''}TGI 色阶以 100 为中心` : ''}
        </span>
      </div>
      <ChartContainer option={option} height={320} empty={isEmpty} emptyText="当前人群暂无该分组数据" />
    </div>
  )
}

function DimensionResultCard(props: IDimensionResultCardProps) {
  const { dimensionResult, display, tgiEnabled, onDisplayChange } = props
  const { draft, querySnapshot, queryDraftSnapshot } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const [exporting, setExporting] = useState(false)

  const safeDisplay = useMemo<IPortraitCardDisplayConfig>(() => ({
    ...createDefaultDisplay(dimensionResult.kind),
    ...display,
  }), [dimensionResult.kind, display])

  const viewModel = useMemo(
    () => selectCardViewModel(dimensionResult, safeDisplay),
    [dimensionResult, safeDisplay],
  )

  const queryDimension = useMemo(() => {
    const id = dimensionResult.dimensionId
    return (
      queryDraftSnapshot?.dimensions.find(d => d.id === id)
      || querySnapshot?.dimensions.find(d => d.id === id)
      || draft.dimensions.find(d => d.id === id)
    )
  }, [queryDraftSnapshot, querySnapshot, draft, dimensionResult.dimensionId])

  const metricMode: 'RATIO' | 'TGI' = tgiEnabled && safeDisplay.metricMode === 'TGI' ? 'TGI' : 'RATIO'
  const topNValue = safeDisplay.topN || 20
  const topNOptions = useMemo(() => {
    const values = [5, 10, 20, 50, 100]
    if (!values.includes(topNValue)) values.push(topNValue)
    values.sort((a, b) => a - b)
    return values.map(n => ({ label: `Top ${n}`, value: n }))
  }, [topNValue])

  const seriesOf = (crowdId: string) => dimensionResult.series.find(s => s.crowdId === crowdId)

  const crowdSizeOf = (crowdId: string): number | undefined => {
    const found = seriesOf(crowdId)
    return found ? found.sampledUsers : undefined
  }

  const handleExportCardImage = async () => {
    if (exporting) return
    const charts = buildCardExportOptions(dimensionResult, safeDisplay, tgiEnabled)
    if (dimensionResult.error || charts.length === 0) {
      message.warning('当前卡片暂无可导出的图表')
      return
    }
    setExporting(true)
    try {
      if (charts.length === 1) {
        await downloadSingleChartOptionToPng(charts[0])
      } else {
        await downloadChartsToPng([{ title: dimensionResult.title, charts }], dimensionResult.title)
      }
    } catch (err) {
      console.warn(err)
      message.error('导出图片失败')
    } finally {
      setExporting(false)
    }
  }

  const hasBaselineLowSample = Boolean(tgiEnabled && dimensionResult.baselineSummary?.lowSample)
  const hasCrowdLowSample = dimensionResult.series.some(s => s.lowSample)

  const mergedOption = useMemo<EChartsOption | null>(() => {
    if (viewModel.viewMode !== 'MERGED' || viewModel.effectiveChartType === 'TABLE') return null
    return buildPortraitChartOption(viewModel, { showTgi: tgiEnabled, metricMode })
  }, [viewModel, tgiEnabled, metricMode])

  const isCrossHeatmapIndependent = viewModel.kind === 'CROSS'
    && viewModel.effectiveChartType === 'HEATMAP'
    && viewModel.viewMode === 'INDEPENDENT'

  const metaParts: string[] = []
  if (viewModel.ratioBaseLabel) metaParts.push(`分母：${viewModel.ratioBaseLabel}`)
  if (dimensionResult.bucketsTruncated) metaParts.push('部分高基数分组已截断展示 Top 候选')
  if (dimensionResult.profileAsOf) metaParts.push(`属性快照：${dimensionResult.profileAsOf}`)

  const renderBody = () => {
    if (dimensionResult.error) {
      return <Alert type="error" showIcon message="该维度计算失败" description={dimensionResult.error} />
    }
    if (viewModel.effectiveChartType === 'TABLE') {
      return (
        <PortraitTableView
          viewModel={viewModel}
          tgiEnabled={tgiEnabled}
          queryDimension={queryDimension}
          dimensionResult={dimensionResult}
        />
      )
    }
    if (isCrossHeatmapIndependent && viewModel.crossMatrix) {
      return (
        <div className={styles.crossGrid}>
          {viewModel.crowds.map(crowd => (
            <CrossHeatmapCell
              key={crowd.crowdId}
              crowdId={crowd.crowdId}
              crowdName={crowd.name}
              crowdSize={crowdSizeOf(crowd.crowdId)}
              matrix={viewModel.crossMatrix as MatrixData}
              metricMode={metricMode}
            />
          ))}
        </div>
      )
    }
    if (viewModel.viewMode === 'MERGED') {
      return (
        <div>
          <ChartContainer
            option={mergedOption}
            height={360}
            empty={viewModel.rows.length === 0}
            emptyText="暂无该分组数据"
          />
          <div className={styles.mergedNote}>统一坐标刻度对比各人群</div>
        </div>
      )
    }
    return (
      <div className={styles.chartGrid}>
        {viewModel.crowds.map(crowd => (
          <CrowdChartCell
            key={crowd.crowdId}
            viewModel={viewModel}
            crowdId={crowd.crowdId}
            crowdName={crowd.name}
            crowdSize={crowdSizeOf(crowd.crowdId)}
            triggeredUsers={seriesOf(crowd.crowdId)?.triggeredUsers}
            sampledUsers={seriesOf(crowd.crowdId)?.sampledUsers}
            tgiEnabled={tgiEnabled}
            metricMode={metricMode}
          />
        ))}
      </div>
    )
  }

  return (
    <div className={`${styles.card} ${dimensionResult.kind === 'CROSS' ? styles.isCross : ''}`}>
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <div className={styles.title}>{dimensionResult.title}</div>
          {metaParts.length > 0 ? <div className={styles.meta}>{metaParts.join(' · ')}</div> : null}
          {hasBaselineLowSample || hasCrowdLowSample ? (
            <div className={styles.meta} style={{ marginTop: 4 }}>
              {hasBaselineLowSample ? (
                <Tooltip title="基准人群分母小于 30，TGI 指数波动较大，请谨慎解读">
                  <Tag color="orange">基准低样本</Tag>
                </Tooltip>
              ) : null}
              {hasCrowdLowSample ? (
                <Tooltip title="人群有效分母小于 30（FIRST/LAST 为触发人数），占比波动较大，请谨慎解读">
                  <Tag color="orange">人群低样本</Tag>
                </Tooltip>
              ) : null}
            </div>
          ) : null}
        </div>
        <Space wrap size={8}>
          <Tooltip title="下载本卡片图片">
            <Button
              size="small"
              htmlType="button"
              loading={exporting}
              disabled={Boolean(dimensionResult.error)}
              onClick={() => void handleExportCardImage()}
            >
              下载图片
            </Button>
          </Tooltip>
          <Segmented
            size="small"
            aria-label={`${dimensionResult.title}展示模式`}
            value={safeDisplay.viewMode || 'INDEPENDENT'}
            options={[
              { label: '独立展示', value: 'INDEPENDENT' },
              { label: '合并视图', value: 'MERGED' },
            ]}
            onChange={v => onDisplayChange({ viewMode: v as PortraitViewMode })}
          />
          <Select
            size="small"
            style={{ width: 104 }}
            aria-label={`${dimensionResult.title}图表类型`}
            value={viewModel.effectiveChartType}
            options={CHART_TYPE_OPTIONS}
            onChange={v => onDisplayChange({ chartType: v as PortraitChartType })}
          />
          <Select
            size="small"
            style={{ width: 132 }}
            aria-label={`${dimensionResult.title}排序规则`}
            value={safeDisplay.sortRule || 'DEFAULT'}
            options={SORT_RULE_OPTIONS}
            onChange={v => onDisplayChange({ sortRule: v as PortraitSortRule })}
          />
          <Space size={4}>
            <span className={styles.controlLabel}>展示</span>
            <Select
              size="small"
              style={{ width: 88 }}
              aria-label={`${dimensionResult.title}展示分组数`}
              value={topNValue}
              options={topNOptions}
              onChange={v => onDisplayChange({ topN: Number(v) })}
            />
            <span className={styles.controlLabel}>组</span>
          </Space>
          {tgiEnabled ? (
            <Segmented
              size="small"
              aria-label={`${dimensionResult.title}指标切换`}
              value={safeDisplay.metricMode === 'TGI' ? 'TGI' : 'RATIO'}
              options={[
                { label: '占比', value: 'RATIO' },
                { label: 'TGI', value: 'TGI' },
              ]}
              onChange={v => onDisplayChange({ metricMode: v as 'RATIO' | 'TGI', showTgi: v === 'TGI' })}
            />
          ) : null}
        </Space>
      </div>
      {viewModel.fallbackApplied ? (
        <div className={styles.fallbackTip}>
          <Tag color="blue">已回退</Tag>
          当前图型在合并视图下以柱状图呈现对比
        </div>
      ) : null}
      <div className={styles.body}>{renderBody()}</div>
    </div>
  )
}

export default DimensionResultCard
