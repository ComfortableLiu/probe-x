import { AggregatorCompareType } from '@probe-x/shared-types/src'
import type { PortraitChartType, PortraitSortRule } from '@probe-x/shared-types/src'

export const PORTRAIT_DRAFT_STORAGE_KEY = 'user-portrait-draft:v1'
export const PORTRAIT_INCOMING_AUDIENCE_KEY = 'portrait:incoming-audience'
export const PORTRAIT_ROUTE_PATH = '/user-analysis/portrait'
export const PORTRAIT_GUIDE_PATH = '/guide/user-analysis/portrait'

export const AGGREGATOR_COMPARE_TEXT: Record<AggregatorCompareType, string> = {
  [AggregatorCompareType.GT]: '大于',
  [AggregatorCompareType.GTE]: '大于等于',
  [AggregatorCompareType.LT]: '小于',
  [AggregatorCompareType.LTE]: '小于等于',
  [AggregatorCompareType.EQ]: '等于',
}

export const CHART_TYPE_OPTIONS: Array<{ value: PortraitChartType; label: string }> = [
  { value: 'COLUMN', label: '柱状图' },
  { value: 'BAR', label: '条形图' },
  { value: 'TABLE', label: '表格' },
  { value: 'HEATMAP', label: '热力图' },
  { value: 'DONUT', label: '环形图' },
  { value: 'PIE', label: '饼图' },
]

export const SORT_RULE_OPTIONS: Array<{ value: PortraitSortRule; label: string }> = [
  { value: 'DEFAULT', label: '默认顺序' },
  { value: 'RATIO_DESC', label: '占比从高到低' },
  { value: 'RATIO_ASC', label: '占比从低到高' },
  { value: 'TGI_DESC', label: 'TGI从高到低' },
  { value: 'TGI_ASC', label: 'TGI从低到高' },
  { value: 'COUNT_DESC', label: '人数从高到低' },
  { value: 'LABEL_ASC', label: '名称排序' },
]
