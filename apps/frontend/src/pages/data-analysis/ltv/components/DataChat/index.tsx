import React, { memo, useMemo, useState } from "react"
import { Select, Table, Tabs } from "antd"
import type { TableProps } from "antd"
import type { EChartsOption, SeriesOption } from "echarts"
import dayjs from "dayjs"
import ChartContainer from "@components/ChartContainer"
import { useLoading, useModel } from "@/hooks"
import { ILtvCohortData, ILtvWindowMetrics } from "@probe-x/shared-types/src"
import { IDataAnalysisLtvState } from "@pages/data-analysis/ltv/type"
import * as styles from "./styles.module.scss"

type LtvMetric = keyof ILtvWindowMetrics

interface ITableRow {
  key: string
  cohortDate: string
  initialUsers: number
  windows: ILtvCohortData['windows']
  dimensionValues?: Record<string, string>
  isSummary?: boolean
}

interface ICohortGroup {
  name: string
  cohorts: ILtvCohortData[]
}

const METRIC_OPTIONS: Array<{ label: string; value: LtvMetric }> = [{
  label: 'LTV（累计人均值）',
  value: 'arpu',
}, {
  label: '总营收',
  value: 'totalRevenue',
}, {
  label: '日营收',
  value: 'dailyRevenue',
}, {
  label: '日营收人数',
  value: 'dailyRevenueUsers',
}, {
  label: '累计营收人数',
  value: 'cumulativeRevenueUsers',
}, {
  label: 'ARPPU',
  value: 'arppu',
}, {
  label: '日新增营收人数',
  value: 'newRevenueUsers',
}]

const MONEY_METRICS: LtvMetric[] = ['arpu', 'totalRevenue', 'dailyRevenue', 'arppu']

function getWindowLabel(day: number) {
  return day === 0 ? 'LTV当日' : `LTV${day}`
}

function formatMetricValue(metric: LtvMetric, value?: number) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) return '-'
  if (MONEY_METRICS.includes(metric)) {
    return Number(value).toLocaleString('zh-CN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }
  return Math.round(Number(value)).toLocaleString('zh-CN')
}

// 未成熟窗口：队列日期 + N 天晚于今天，该窗口的数据尚未积累完整
function isWindowImmature(cohortDate: string, day: number) {
  return dayjs(cohortDate).add(day, 'day').isAfter(dayjs(), 'day')
}

// 跨队列聚合时人数和金额求和，ARPU/ARPPU 使用求和后的分子分母重新计算
function aggregateMetric(cohorts: ILtvCohortData[], day: number, eventKey: string, metric: LtvMetric) {
  const rows = cohorts.flatMap(cohort => {
    if (isWindowImmature(cohort.cohortDate, day)) return []
    const metrics = cohort.windows.find(item => item.day === day)?.metrics[eventKey]
    return metrics ? [{ cohort, metrics }] : []
  })
  if (!rows.length) return null

  if (metric === 'arpu' || metric === 'arppu') {
    const revenue = rows.reduce((sum, row) => sum + (Number(row.metrics.totalRevenue) || 0), 0)
    const denominator = rows.reduce((sum, row) => sum + (metric === 'arpu'
      ? Number(row.cohort.initialUsers) || 0
      : Number(row.metrics.cumulativeRevenueUsers) || 0), 0)
    return denominator ? revenue / denominator : 0
  }

  return rows.reduce((sum, row) => sum + (Number(row.metrics[metric]) || 0), 0)
}

function DataChat() {

  // 使用查询参数快照渲染，避免修改筛选配置后结果区实时跟随变化（需点击「查询」才更新）
  const {
    data,
    querySnapshot,
  } = useModel<IDataAnalysisLtvState>('dataAnalysisLtvModel')

  const loading = useLoading()
  const [metric, setMetric] = useState<LtvMetric>('arpu')
  const [eventKey, setEventKey] = useState('total')
  const [comparisonWindow, setComparisonWindow] = useState<number>()

  const cohorts = useMemo(() => data?.cohorts || [], [data])
  const dimensions = useMemo(() => (querySnapshot?.dimension || []).filter(Boolean), [querySnapshot])
  const windows = useMemo(() => {
    const source = querySnapshot?.ltvWindows?.length
      ? querySnapshot.ltvWindows
      : data?.summary.windows.map(item => item.day) || []
    return [...new Set(source)].sort((a, b) => a - b)
  }, [data, querySnapshot])
  const cohortDates = useMemo(() => [...new Set(cohorts.map(cohort => cohort.cohortDate))].sort(), [cohorts])

  const activeEventKey = eventKey === 'total' || data?.events.some(event => event.key === eventKey) ? eventKey : 'total'
  const activeComparisonWindow = comparisonWindow !== undefined && windows.includes(comparisonWindow)
    ? comparisonWindow
    : windows[0]

  const eventOptions = useMemo(() => [
    ...(data?.events || []).map(event => ({
      label: event.eventName,
      value: event.key,
    })),
    {
      label: '总计',
      value: 'total',
    },
  ], [data])

  const dimensionGroups = useMemo<ICohortGroup[]>(() => {
    if (!dimensions.length) return []
    const groups = new Map<string, ICohortGroup>()
    cohorts.forEach(cohort => {
      const values = dimensions.map(dimension => cohort.dimensionValues?.[dimension] || '-')
      const key = JSON.stringify(values)
      const group = groups.get(key) || {
        name: values.join(' / '),
        cohorts: [],
      }
      group.cohorts.push(cohort)
      groups.set(key, group)
    })
    return [...groups.values()]
  }, [cohorts, dimensions])

  // 趋势图：无维度时对比各营收事件，有维度时按维度组合展示当前事件
  const trendOption = useMemo<EChartsOption | null>(() => {
    if (!data || !windows.length) return null
    let series: SeriesOption[]
    if (dimensions.length) {
      series = dimensionGroups.map(group => ({
        name: group.name,
        type: 'line',
        smooth: true,
        data: windows.map(day => aggregateMetric(group.cohorts, day, activeEventKey, metric) ?? 0),
      }))
    } else {
      const events = [...data.events, {
        key: 'total',
        eventName: '总计',
        valueProperty: '',
      }]
      series = events.map(event => ({
        name: event.eventName,
        type: 'line',
        smooth: true,
        data: windows.map(day => {
          const windowData = data.summary.windows.find(item => item.day === day)
          return Number(windowData?.metrics[event.key]?.[metric]) || 0
        }),
      }))
    }
    if (!series.length) return null
    return {
      tooltip: {
        trigger: 'axis',
      },
      toolbox: {
        feature: {
          saveAsImage: {},
        },
      },
      legend: {
        type: 'scroll',
        top: 0,
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: windows.map(getWindowLabel),
      },
      yAxis: {
        type: 'value',
      },
      series,
    }
  }, [activeEventKey, data, dimensionGroups, dimensions.length, metric, windows])

  // 对比图：x 轴为初始日期，按当前营收事件比较各队列在所选窗口的表现
  const comparisonOption = useMemo<EChartsOption | null>(() => {
    if (!data || !cohortDates.length || activeComparisonWindow === undefined) return null
    const day = activeComparisonWindow
    let series: SeriesOption[]
    if (dimensions.length) {
      series = dimensionGroups.map(group => ({
        name: group.name,
        type: 'line',
        smooth: true,
        data: cohortDates.map(date => aggregateMetric(
          group.cohorts.filter(cohort => cohort.cohortDate === date),
          day,
          activeEventKey,
          metric,
        )),
      }))
    } else {
      const eventName = activeEventKey === 'total'
        ? '总计'
        : data.events.find(event => event.key === activeEventKey)?.eventName || activeEventKey
      series = [{
        name: eventName,
        type: 'line',
        smooth: true,
        data: cohortDates.map(date => aggregateMetric(
          cohorts.filter(cohort => cohort.cohortDate === date),
          day,
          activeEventKey,
          metric,
        )),
      }]
    }
    if (!series.length) return null
    return {
      tooltip: {
        trigger: 'axis',
      },
      toolbox: {
        feature: {
          saveAsImage: {},
        },
      },
      legend: {
        type: 'scroll',
        top: 0,
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: cohortDates,
        axisLabel: {
          rotate: cohortDates.length > 10 ? 30 : 0,
        },
      },
      yAxis: {
        type: 'value',
      },
      series,
    }
  }, [activeComparisonWindow, activeEventKey, cohortDates, cohorts, data, dimensionGroups, dimensions.length, metric])

  const dataSource = useMemo<ITableRow[]>(() => {
    if (!data) return []
    const rows: ITableRow[] = data.cohorts.map((cohort, index) => ({
      ...cohort,
      key: `cohort_${index}`,
    }))
    if (data.summary) {
      rows.push({
        key: 'summary',
        cohortDate: '',
        initialUsers: data.summary.initialUsers,
        windows: data.summary.windows,
        isSummary: true,
      })
    }
    return rows
  }, [data])

  const columns = useMemo<TableProps<ITableRow>['columns']>(() => {
    const dimensionColumns = dimensions.map((dimension, index) => ({
      title: dimension,
      key: `dimension_${dimension}`,
      render: (_: unknown, record: ITableRow) => {
        if (record.isSummary) return index === 0 ? '合计' : '-'
        return record.dimensionValues?.[dimension] || '-'
      },
    }))
    const windowColumns = windows.map(day => ({
      title: getWindowLabel(day),
      key: `window_${day}`,
      render: (_: unknown, record: ITableRow) => {
        if (!record.isSummary && isWindowImmature(record.cohortDate, day)) return '-'
        const metrics = record.windows.find(item => item.day === day)?.metrics[activeEventKey]
        return formatMetricValue(metric, metrics?.[metric])
      },
    }))
    return [
      ...dimensionColumns,
      {
        title: '初始日期',
        key: 'cohortDate',
        render: (_: unknown, record: ITableRow) => {
          if (record.isSummary) return dimensions.length ? '-' : '合计'
          return record.cohortDate
        },
      },
      {
        title: '初始人数',
        key: 'initialUsers',
        render: (_: unknown, record: ITableRow) => Math.round(Number(record.initialUsers) || 0).toLocaleString('zh-CN'),
      },
      ...windowColumns,
    ]
  }, [activeEventKey, dimensions, metric, windows])

  const queryLoading = !!loading.dataAnalysisLtvModel.submitQuery

  return (
    <div className={styles.container}>
      <div className={styles.toolbar}>
        <span>指标</span>
        <Select
          className={styles.metricSelect}
          value={metric}
          options={METRIC_OPTIONS}
          onChange={setMetric}
        />
        <span>营收事件</span>
        <Select
          className={styles.eventSelect}
          value={activeEventKey}
          options={eventOptions}
          onChange={setEventKey}
        />
      </div>

      <Tabs
        defaultActiveKey="trend"
        items={[{
          key: 'trend',
          label: '趋势',
          children: (
            <ChartContainer
              option={trendOption}
              height={400}
              loading={queryLoading}
              emptyText="暂无数据，请先查询"
            />
          ),
        }, {
          key: 'compare',
          label: '对比',
          children: (
            <div className={styles.compareContainer}>
              <div className={styles.windowSelector}>
                <span>LTV 窗口</span>
                <Select
                  className={styles.windowSelect}
                  value={activeComparisonWindow}
                  options={windows.map(day => ({
                    label: getWindowLabel(day),
                    value: day,
                  }))}
                  onChange={setComparisonWindow}
                />
              </div>
              <ChartContainer
                option={comparisonOption}
                height={400}
                loading={queryLoading}
                emptyText="暂无数据，请先查询"
              />
            </div>
          ),
        }]}
      />

      <Table<ITableRow>
        bordered
        dataSource={dataSource}
        columns={columns}
        pagination={false}
        scroll={{ x: 'max-content' }}
        loading={queryLoading}
        rowKey="key"
        rowClassName={record => record.isSummary ? styles.summaryRow : ''}
      />
    </div>
  )
}

export default memo(DataChat)
