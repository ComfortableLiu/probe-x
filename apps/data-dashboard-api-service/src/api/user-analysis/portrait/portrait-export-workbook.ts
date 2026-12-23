import ExcelJS from 'exceljs'
import type {
  IPortraitDimensionResult,
  IPortraitMetricValue,
  IPortraitQueryReq,
  IPortraitQueryRes,
} from '@probe-x/shared-types/src'
import { pickSignificantFeatures } from './portrait-result-assembler'

export const PORTRAIT_DOWNLOAD_QUEUE = 'user-portrait-download-queue'
export const PORTRAIT_DOWNLOAD_TASK = 'user-portrait-download-task'
export const PORTRAIT_DOWNLOAD_TASK_KEY = (process.env.NODE_ENV || 'development') + ':data-dashboard-api-service:portrait-download:'

export interface IPortraitDownloadJobData {
  taskId: string
  createTime: number
  initiator: { userId: number; username: string }
  reportId?: string
  request?: IPortraitQueryReq
}

const PERCENT_FORMAT = '0.00%'
const TGI_FORMAT = '0.00'

function addHeaderRow(ws: ExcelJS.Worksheet, headers: string[]): void {
  const row = ws.addRow(headers)
  row.font = { bold: true }
}

function setDefaultWidths(ws: ExcelJS.Worksheet, count: number): void {
  ws.columns = Array.from({ length: count }, (_, i) => ({ width: i < 3 ? 28 : 18 }))
}

function buildCrowdColumnSpec(crowds: Array<{ name?: string }>, enableTgi: boolean): {
  headers: string[]
  perCrowd: number
} {
  const headers: string[] = []
  for (const c of crowds) {
    headers.push(`${c.name}·人数`, `${c.name}·占比`)
    if (enableTgi) headers.push(`${c.name}·TGI`)
  }
  return { headers, perCrowd: enableTgi ? 3 : 2 }
}

function formatColumns(prefixCols: number, crowdCount: number, perCrowd: number): { percentCols: number[]; tgiCols: number[] } {
  const percentCols: number[] = []
  const tgiCols: number[] = []
  for (let i = 0; i < crowdCount; i++) {
    const start = prefixCols + i * perCrowd + 1
    percentCols.push(start + 1)
    if (perCrowd === 3) tgiCols.push(start + 2)
  }
  return { percentCols, tgiCols }
}

function pushMetricValues(
  out: Array<string | number | null>,
  metric: IPortraitMetricValue | undefined,
  enableTgi: boolean,
): void {
  const count = Number(metric?.count ?? 0)
  out.push(Number.isFinite(count) ? count : 0)
  const ratio = typeof metric?.ratio === 'number' && Number.isFinite(metric.ratio) ? metric.ratio : 0
  out.push(ratio)
  if (enableTgi) {
    const tgi = metric && typeof metric.tgi === 'number' && Number.isFinite(metric.tgi) ? metric.tgi : null
    out.push(tgi)
  }
}

function writeFormattedRows(
  ws: ExcelJS.Worksheet,
  valuesList: Array<Array<string | number | null>>,
  percentCols: number[],
  tgiCols: number[],
): void {
  for (const values of valuesList) {
    const row = ws.addRow(values)
    for (const col of percentCols) row.getCell(col).numFmt = PERCENT_FORMAT
    for (const col of tgiCols) row.getCell(col).numFmt = TGI_FORMAT
  }
}

function nonErrorDims(result: IPortraitQueryRes, kind: 'PROPERTY' | 'CROSS' | 'BEHAVIOR'): IPortraitDimensionResult[] {
  const results = Array.isArray(result?.results) ? result.results : []
  return results.filter(d => d && d.kind === kind && !d.error)
}

function findSeries(dim: IPortraitDimensionResult, crowdId: string) {
  return Array.isArray(dim.series) ? dim.series.find(s => s.crowdId === crowdId) : undefined
}

export function buildPortraitWorkbook(result: IPortraitQueryRes): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook()
  const crowds = Array.isArray(result?.crowdSummaries) ? result.crowdSummaries : []
  const enableTgi = result?.tgiEnabled === true

  // 1. 人群概览
  const overview = workbook.addWorksheet('人群概览')
  overview.columns = [
    { width: 28 },
    { width: 28 },
    { width: 28 },
    { width: 18 },
    { width: 18 },
    { width: 20 },
    { width: 36 },
  ]
  addHeaderRow(overview, ['项目', '值'])
  overview.addRow(['分析名称', '用户群画像分析'])
  overview.addRow(['生成时间', result?.updateTime || ''])
  overview.addRow(['行为数据截止日期', result?.dataEndDate || ''])
  overview.addRow(['属性快照日期', result?.profileAsOf || '最新快照'])
  const sampleRateRow = overview.addRow(['抽样比例', result?.sampleRate ?? 0])
  sampleRateRow.getCell(2).numFmt = PERCENT_FORMAT
  overview.addRow(['TGI开关', enableTgi ? '开启' : '关闭'])
  overview.addRow([])
  addHeaderRow(overview, ['人群名称', '角色', '人群ID', '来源类型', '抽样前人数', '抽样后参与人数', '备注'])
  for (const c of crowds) {
    const sourceType = c?.source?.type
    const sourceLabel = sourceType === 'SEGMENT' ? '已有分群' : sourceType === 'RULE' ? '规则筛选' : String(sourceType || '')
    overview.addRow([
      c.name || '',
      c.role === 'TARGET' ? '目标人群' : '对比人群',
      c.crowdId || '',
      sourceLabel,
      Number(c.totalUsers || 0),
      Number(c.sampledUsers || 0),
      c.warning || '',
    ])
  }

  const crowdSpec = buildCrowdColumnSpec(crowds, enableTgi)

  // 2. 属性分布
  const propSheet = workbook.addWorksheet('属性分布')
  const propHeaders = ['画像维度', '分组值', ...crowdSpec.headers]
  addHeaderRow(propSheet, propHeaders)
  const propFmt = formatColumns(2, crowds.length, crowdSpec.perCrowd)
  const propRows: Array<Array<string | number | null>> = []
  for (const dim of nonErrorDims(result, 'PROPERTY')) {
    for (const bucket of dim.buckets || []) {
      const values: Array<string | number | null> = [dim.title || '', bucket.label ?? bucket.key]
      for (const c of crowds) {
        pushMetricValues(values, findSeries(dim, c.crowdId)?.values?.[bucket.key], enableTgi)
      }
      propRows.push(values)
    }
  }
  writeFormattedRows(propSheet, propRows, propFmt.percentCols, propFmt.tgiCols)
  setDefaultWidths(propSheet, propHeaders.length)

  // 3. 属性交叉分布
  const crossSheet = workbook.addWorksheet('属性交叉分布')
  const crossHeaders = ['画像维度', '行分组', '列分组', ...crowdSpec.headers]
  addHeaderRow(crossSheet, crossHeaders)
  const crossFmt = formatColumns(3, crowds.length, crowdSpec.perCrowd)
  const crossRows: Array<Array<string | number | null>> = []
  for (const dim of nonErrorDims(result, 'CROSS')) {
    for (const rb of dim.rowBuckets || []) {
      for (const cb of dim.columnBuckets || []) {
        const values: Array<string | number | null> = [dim.title || '', rb.label ?? rb.key, cb.label ?? cb.key]
        const cellKey = `${rb.key}::${cb.key}`
        for (const c of crowds) {
          pushMetricValues(values, findSeries(dim, c.crowdId)?.cellValues?.[cellKey], enableTgi)
        }
        crossRows.push(values)
      }
    }
  }
  writeFormattedRows(crossSheet, crossRows, crossFmt.percentCols, crossFmt.tgiCols)
  setDefaultWidths(crossSheet, crossHeaders.length)

  // 4. 用户行为分布
  const behSheet = workbook.addWorksheet('用户行为分布')
  const behTriggerHeaders = crowds.map(c => `${c.name}·触发人数`)
  const behHeaders = ['画像维度', '分组值', '占比口径', ...crowdSpec.headers, ...behTriggerHeaders]
  addHeaderRow(behSheet, behHeaders)
  const behFmt = formatColumns(3, crowds.length, crowdSpec.perCrowd)
  const behRows: Array<Array<string | number | null>> = []
  for (const dim of nonErrorDims(result, 'BEHAVIOR')) {
    for (const bucket of dim.buckets || []) {
      const values: Array<string | number | null> = [dim.title || '', bucket.label ?? bucket.key, dim.ratioBaseLabel || '']
      for (const c of crowds) {
        pushMetricValues(values, findSeries(dim, c.crowdId)?.values?.[bucket.key], enableTgi)
      }
      for (const c of crowds) {
        const series = findSeries(dim, c.crowdId)
        values.push(series && series.triggeredUsers !== undefined ? series.triggeredUsers : null)
      }
      behRows.push(values)
    }
  }
  writeFormattedRows(behSheet, behRows, behFmt.percentCols, behFmt.tgiCols)
  setDefaultWidths(behSheet, behHeaders.length)

  // 5. 显著特征Top10（仅 TGI 开启）
  if (enableTgi) {
    const topSheet = workbook.addWorksheet('显著特征Top10')
    const topHeaders = ['排名', '画像维度', '特征值', '目标占比', '基准占比', 'TGI']
    addHeaderRow(topSheet, topHeaders)
    const features = pickSignificantFeatures({ result, limit: 10 })
    features.forEach((item, i) => {
      const row = topSheet.addRow([i + 1, item.dimensionTitle, item.bucketLabel, item.ratio, item.baselineRatio, item.tgi])
      row.getCell(4).numFmt = PERCENT_FORMAT
      row.getCell(5).numFmt = PERCENT_FORMAT
      row.getCell(6).numFmt = TGI_FORMAT
    })
    setDefaultWidths(topSheet, topHeaders.length)
  }

  return workbook
}
