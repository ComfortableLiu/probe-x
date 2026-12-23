import type { EChartsOption } from 'echarts'
import type { IPortraitCardDisplayConfig, IPortraitDimensionResult } from '@probe-x/shared-types/src'
import {
  buildCrossCellMapKey,
  buildCrossHeatmapOption,
  buildPortraitChartOption,
  formatPercent,
  formatTgi,
  selectCardViewModel,
} from './utils'

export interface IExportChartOptionItem {
  title: string
  option: EChartsOption
}

const MAX_CHARTS_PER_BATCH = 10
const CHART_WIDTH = 900
const CHART_HEIGHT = 480
const CANVAS_PAD = 24
const CELL_GAP = 24
const HEADER_HEIGHT = 64
const CELL_TITLE_HEIGHT = 32

export function buildCardExportOptions(
  dimensionResult: IPortraitDimensionResult,
  display: IPortraitCardDisplayConfig,
  tgiEnabled: boolean,
): IExportChartOptionItem[] {
  if (dimensionResult.error) return []

  const viewModel = selectCardViewModel(dimensionResult, display)
  const metricMode: 'RATIO' | 'TGI' = tgiEnabled && display.metricMode === 'TGI' ? 'TGI' : 'RATIO'
  const showTgi = tgiEnabled
  const items: IExportChartOptionItem[] = []

  if (
    dimensionResult.kind === 'CROSS'
    && viewModel.viewMode === 'INDEPENDENT'
    && viewModel.effectiveChartType === 'HEATMAP'
  ) {
    const matrix = viewModel.crossMatrix || { rows: [], columns: [], cells: {} }
    const rowLabels = matrix.rows.map(r => r.label)
    const colLabels = matrix.columns.map(c => c.label)
    for (const crowd of viewModel.crowds) {
      const data: Array<[number, number, number | null]> = []
      matrix.rows.forEach((row, ri) => {
        matrix.columns.forEach((col, ci) => {
          const cell = matrix.cells[buildCrossCellMapKey(crowd.crowdId, row.key, col.key)]
          const val = metricMode === 'TGI' ? (cell?.tgi ?? null) : (cell?.ratio ?? 0)
          data.push([ci, ri, val])
        })
      })
      const baseOption = buildCrossHeatmapOption({ rows: rowLabels, columns: colLabels, data, metricMode })
      const option: EChartsOption = {
        ...baseOption,
        tooltip: {
          position: 'top',
          formatter: (p: any) => {
            const valArr = Array.isArray(p?.value) ? p.value : []
            const ci = Number(valArr[0])
            const ri = Number(valArr[1])
            const row = matrix.rows[ri]
            const col = matrix.columns[ci]
            if (!row || !col) return ''
            const cell = matrix.cells[buildCrossCellMapKey(crowd.crowdId, row.key, col.key)]
            const v = valArr[2]
            const tgiText = metricMode === 'TGI' ? `<br/>TGI：${formatTgi(typeof v === 'number' ? v : null)}` : ''
            return `${row.label} × ${col.label}<br/>占比：${formatPercent(cell?.ratio)}${tgiText}`
          },
        },
      }
      items.push({ title: `${dimensionResult.title} - ${crowd.name}`, option })
    }
    return items
  }

  if (viewModel.effectiveChartType !== 'TABLE' && viewModel.viewMode === 'INDEPENDENT') {
    for (const crowd of viewModel.crowds) {
      const option = buildPortraitChartOption(viewModel, { showTgi, metricMode, onlyCrowdId: crowd.crowdId })
      if (option) {
        items.push({ title: `${dimensionResult.title} - ${crowd.name}`, option })
      }
    }
    return items
  }

  if (viewModel.effectiveChartType === 'TABLE') {
    const option = buildPortraitChartOption({ ...viewModel, effectiveChartType: 'COLUMN' }, { showTgi, metricMode })
    if (option) {
      items.push({ title: `${dimensionResult.title}（数据柱状图）`, option })
    }
    return items
  }

  const mergedOption = buildPortraitChartOption(viewModel, { showTgi, metricMode })
  if (mergedOption) {
    items.push({ title: dimensionResult.title, option: mergedOption })
  }
  return items
}

function safeFileBaseName(name: string): string {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^[_.]+|[_.]+$/g, '')
    .slice(0, 80)
  return cleaned || '用户群画像'
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图表离屏渲染图片加载失败'))
    img.src = src
  })
}

function triggerDataUrlDownload(dataUrl: string, fileName: string): void {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = fileName
  a.style.display = 'none'
  document.body.appendChild(a)
  try {
    a.click()
  } finally {
    a.remove()
  }
}

/**
 * 离屏渲染图表并合成白底 PNG 下载。
 * 每批最多 10 张（约 1872 × 2744 px，远低于浏览器 canvas 高度上限），多批之间间隔 400ms 降低多文件下载拦截概率。
 * 返回实际下载的 PNG 文件批次数。
 */
export async function downloadChartsToPng(
  sections: Array<{ title: string; charts: IExportChartOptionItem[] }>,
  pageTitle: string,
): Promise<number> {
  const flat: IExportChartOptionItem[] = []
  for (const section of sections || []) {
    for (const chart of section.charts || []) {
      if (chart && chart.option) {
        flat.push({ title: chart.title || section.title, option: chart.option })
      }
    }
  }
  if (flat.length === 0) return 0

  const echarts = await import('echarts')
  const totalBatches = Math.ceil(flat.length / MAX_CHARTS_PER_BATCH)
  const safeBase = safeFileBaseName(pageTitle)
  const exportedAt = new Date().toLocaleString()

  for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
    const batch = flat.slice(batchIndex * MAX_CHARTS_PER_BATCH, (batchIndex + 1) * MAX_CHARTS_PER_BATCH)
    const host = document.createElement('div')
    host.style.width = `${CHART_WIDTH}px`
    host.style.height = `${CHART_HEIGHT}px`
    host.style.position = 'fixed'
    host.style.left = '-10000px'
    host.style.top = '0'
    host.style.pointerEvents = 'none'
    document.body.appendChild(host)

    const dataUrls: string[] = []
    try {
      for (const item of batch) {
        const chart = echarts.init(host, undefined, { renderer: 'canvas', width: CHART_WIDTH, height: CHART_HEIGHT })
        try {
          chart.setOption({ ...item.option, animation: false }, true)
          dataUrls.push(chart.getDataURL({ type: 'png', pixelRatio: 1, backgroundColor: '#ffffff' }))
        } finally {
          chart.dispose()
        }
      }
    } finally {
      host.remove()
    }

    const images = await Promise.all(dataUrls.map(url => loadImage(url)))
    const cols = batch.length === 1 ? 1 : 2
    const rows = Math.ceil(batch.length / cols)
    const cellW = CHART_WIDTH + CELL_GAP
    const canvas = document.createElement('canvas')
    canvas.width = cols * CHART_WIDTH + (cols - 1) * CELL_GAP + CANVAS_PAD * 2
    canvas.height = HEADER_HEIGHT + rows * (CELL_TITLE_HEIGHT + CHART_HEIGHT) + (rows - 1) * CELL_GAP + CANVAS_PAD
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('当前浏览器不支持 Canvas 2D 导出')

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    ctx.fillStyle = '#222222'
    ctx.font = 'bold 20px sans-serif'
    ctx.textAlign = 'left'
    ctx.fillText(pageTitle.slice(0, 60), CANVAS_PAD, 28)
    ctx.fillStyle = '#666666'
    ctx.font = '12px sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText(`导出时间：${exportedAt}`, canvas.width - CANVAS_PAD, 26)
    ctx.textAlign = 'left'

    images.forEach((img, index) => {
      const r = Math.floor(index / cols)
      const c = index % cols
      const x = CANVAS_PAD + c * cellW
      const cellTop = HEADER_HEIGHT + r * (CELL_TITLE_HEIGHT + CHART_HEIGHT + CELL_GAP)
      ctx.fillStyle = '#222222'
      ctx.font = '14px sans-serif'
      ctx.fillText(batch[index].title.slice(0, 50), x, cellTop + 20)
      ctx.drawImage(img, x, cellTop + CELL_TITLE_HEIGHT, CHART_WIDTH, CHART_HEIGHT)
    })

    const fileName = totalBatches === 1
      ? `${safeBase}.png`
      : `${safeBase}_第${batchIndex + 1}部分_共${totalBatches}批.png`
    triggerDataUrlDownload(canvas.toDataURL('image/png'), fileName)

    if (batchIndex < totalBatches - 1) {
      await new Promise(resolve => setTimeout(resolve, 400))
    }
  }

  return totalBatches
}

export async function downloadSingleChartOptionToPng(item: IExportChartOptionItem): Promise<void> {
  await downloadChartsToPng([{ title: item.title, charts: [item] }], item.title)
}
