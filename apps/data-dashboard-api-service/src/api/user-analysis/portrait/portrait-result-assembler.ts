import {
  MAX_PORTRAIT_RETURNED_BUCKETS,
  PORTRAIT_LOW_SAMPLE_THRESHOLD,
} from '../../../../../../libs/shared-types/src'
import type {
  IPortraitBucketDef,
  IPortraitDimensionResult,
  IPortraitMetricValue,
  IPortraitQueryRes,
  IUserPropertyNumericBucket,
  PortraitDimensionConfig,
  PortraitFeatureBucketKind,
} from '../../../../../../libs/shared-types/src'
import { PORTRAIT_BASELINE_CROWD_ID } from './portrait-dimension-sql-builder'

export interface IAssembleDimensionInput {
  dimension: PortraitDimensionConfig
  rows: Array<Record<string, any>>
  sources: Array<{ crowdId: string; name: string; role: 'TARGET' | 'COMPARISON'; sampledUsers: number; totalUsers: number }>
  baselineSource?: { name: string; sampledUsers: number; totalUsers: number }
  enableTgi: boolean
}

function toSafeCount(value: any): number {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0
}

export function computeRatio(count: number, denominator: number): number {
  if (!(denominator > 0)) return 0
  const ratio = count / denominator
  return Number.isFinite(ratio) ? ratio : 0
}

export function computeTgi(
  targetRatio: number,
  baselineRatio: number | undefined | null,
): number | null {
  if (
    typeof baselineRatio === 'number'
    && Number.isFinite(baselineRatio)
    && baselineRatio > 0
    && typeof targetRatio === 'number'
    && Number.isFinite(targetRatio)
    && targetRatio >= 0
  ) {
    const tgi = Number(((targetRatio / baselineRatio) * 100).toFixed(2))
    return Number.isFinite(tgi) ? tgi : null
  }
  return null
}

export function getDimensionTitle(dimension: PortraitDimensionConfig): string {
  const customTitle = dimension?.title?.trim()
  if (customTitle) return customTitle

  if (dimension.kind === 'PROPERTY') return dimension.propertyName
  if (dimension.kind === 'CROSS') {
    return `${dimension.rowProperty.propertyName} × ${dimension.columnProperty.propertyName}`
  }
  if (dimension.kind === 'BEHAVIOR') {
    if (dimension.behaviorMode === 'BEHAVIOR_METRIC') {
      return `${dimension.eventName}·${dimension.metric === 'COUNT' ? '触发次数' : `${dimension.metricPropertyName}累计值`}`
    }
    const modeLabel = dimension.valueMode === 'FIRST' ? '首次' : dimension.valueMode === 'LAST' ? '末次' : '触达人数'
    return `${dimension.eventName}·${dimension.propertyName}（${modeLabel}）`
  }
  return String((dimension as { id?: string })?.id || '画像维度')
}

function bucketKindOf(key: string): PortraitFeatureBucketKind {
  if (key === '__unknown__') return 'UNKNOWN'
  if (key === '__other__') return 'OTHER'
  if (key.startsWith('r_')) return 'RANGE'
  return 'VALUE'
}

function kindRank(kind: PortraitFeatureBucketKind): number {
  if (kind === 'RANGE') return 0
  if (kind === 'VALUE') return 1
  if (kind === 'OTHER') return 2
  return 3
}

function isNumericLabel(label: string): boolean {
  return typeof label === 'string' && label.trim() !== '' && Number.isFinite(Number(label))
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function sortBucketItems(items: Array<{ key: string; label?: string }>): IPortraitBucketDef[] {
  const defs: IPortraitBucketDef[] = items.map(item => {
    const kind = bucketKindOf(item.key)
    let label = typeof item.label === 'string' ? item.label : item.key
    if (kind === 'UNKNOWN') label = '未知'
    else if (kind === 'OTHER') label = '其他'
    else if (label === '') label = '(空字符串)'
    return { key: item.key, label, kind, sortOrder: 0 }
  })

  const valueDefs = defs.filter(d => d.kind === 'VALUE')
  const numericLabels = valueDefs.length > 0 && valueDefs.every(d => isNumericLabel(d.label))

  defs.sort((a, b) => {
    const rankDiff = kindRank(a.kind) - kindRank(b.kind)
    if (rankDiff !== 0) return rankDiff
    if (a.kind === 'RANGE') {
      const numDiff = Number(a.key.slice(2)) - Number(b.key.slice(2))
      return numDiff !== 0 ? numDiff : compareStrings(a.key, b.key)
    }
    if (a.kind === 'VALUE') {
      if (numericLabels) {
        const numDiff = Number(a.label) - Number(b.label)
        return numDiff !== 0 ? numDiff : compareStrings(a.key, b.key)
      }
      const labelCmp = a.label.localeCompare(b.label)
      return labelCmp !== 0 ? labelCmp : compareStrings(a.key, b.key)
    }
    return compareStrings(a.key, b.key)
  })

  return defs.map((def, index) => ({ ...def, sortOrder: index }))
}

function pickTargetCrowdId(sources: IAssembleDimensionInput['sources']): string | undefined {
  const target = sources.find(s => s.role === 'TARGET') || sources[0]
  return target?.crowdId
}

function selectOneDimBuckets(rows: Array<Record<string, any>>, targetCrowdId?: string): {
  buckets: IPortraitBucketDef[]
  truncated: boolean
} {
  const labels = new Map<string, string>()
  const totalCounts = new Map<string, number>()
  const targetCounts = new Map<string, number>()

  for (const row of rows) {
    if (!row || row.crowd_id === PORTRAIT_BASELINE_CROWD_ID) continue
    const rawKey = row.bucket_key
    if (rawKey === null || rawKey === undefined || rawKey === '') continue
    const key = String(rawKey)
    const label = typeof row.bucket_label === 'string' ? row.bucket_label : ''
    if (!labels.has(key) || (!labels.get(key) && label)) labels.set(key, label)
    const cnt = toSafeCount(row.cnt)
    totalCounts.set(key, (totalCounts.get(key) || 0) + cnt)
    if (targetCrowdId !== undefined && row.crowd_id === targetCrowdId) {
      targetCounts.set(key, (targetCounts.get(key) || 0) + cnt)
    }
  }

  const candidates: Array<{ key: string; label: string; isProtected: boolean; targetCount: number; totalCount: number }> = []
  for (const [key, label] of labels) {
    const isRange = key.startsWith('r_')
    const totalCount = totalCounts.get(key) || 0
    if (!isRange && totalCount <= 0) continue
    candidates.push({
      key,
      label,
      isProtected: isRange || key === '__unknown__' || key === '__other__',
      targetCount: targetCounts.get(key) || 0,
      totalCount,
    })
  }

  let truncated = false
  let kept = candidates
  if (candidates.length > MAX_PORTRAIT_RETURNED_BUCKETS) {
    truncated = true
    kept = [...candidates].sort((a, b) => {
      if (a.isProtected !== b.isProtected) return a.isProtected ? -1 : 1
      if (a.targetCount !== b.targetCount) return b.targetCount - a.targetCount
      if (a.totalCount !== b.totalCount) return b.totalCount - a.totalCount
      return compareStrings(a.key, b.key)
    }).slice(0, MAX_PORTRAIT_RETURNED_BUCKETS)
  }

  return {
    buckets: sortBucketItems(kept.map(item => ({ key: item.key, label: item.label }))),
    truncated,
  }
}

function sumCountsByKey(
  rows: Array<Record<string, any>>,
  crowdId: string,
  keySelector: (row: Record<string, any>) => string,
): Map<string, number> {
  const map = new Map<string, number>()
  for (const row of rows) {
    if (!row || row.crowd_id !== crowdId) continue
    const key = keySelector(row)
    map.set(key, (map.get(key) || 0) + toSafeCount(row.cnt))
  }
  return map
}

function triggeredUsersForCrowd(rows: Array<Record<string, any>>, crowdId: string): number {
  const first = rows.find(row => row && row.crowd_id === crowdId)
  return first ? toSafeCount(first.crowd_triggered) : 0
}

function buildBaselineSummary(
  denominator: number,
  values?: Record<string, IPortraitMetricValue>,
  cellValues?: Record<string, IPortraitMetricValue>,
): NonNullable<IPortraitDimensionResult['baselineSummary']> {
  const summary: NonNullable<IPortraitDimensionResult['baselineSummary']> = {
    denominator,
    lowSample: denominator < PORTRAIT_LOW_SAMPLE_THRESHOLD,
    values: values || {},
  }
  if (cellValues) summary.cellValues = cellValues
  return summary
}

export function assembleDimensionResult(input: IAssembleDimensionInput): IPortraitDimensionResult {
  if (!input || !input.dimension) throw new Error('组装画像结果缺少维度配置')
  const dimension = input.dimension
  const rows = Array.isArray(input.rows) ? input.rows : []
  const sources = Array.isArray(input.sources) ? input.sources : []
  const enableTgi = input.enableTgi === true
  const hasBaselineSource = enableTgi && Boolean(input.baselineSource)
  const targetCrowdId = pickTargetCrowdId(sources)
  const title = getDimensionTitle(dimension)
  const profileAsOfExtra = dimension.profileAsOf ? { profileAsOf: dimension.profileAsOf } : {}

  if (dimension.kind === 'CROSS') {
    const rowLabelMap = new Map<string, string>()
    const colLabelMap = new Map<string, string>()
    for (const row of rows) {
      if (!row || row.row_key === undefined || row.col_key === undefined) continue
      const rk = String(row.row_key)
      const ck = String(row.col_key)
      const rl = typeof row.row_label === 'string' ? row.row_label : ''
      const cl = typeof row.col_label === 'string' ? row.col_label : ''
      if (!rowLabelMap.has(rk) || (!rowLabelMap.get(rk) && rl)) rowLabelMap.set(rk, rl)
      if (!colLabelMap.has(ck) || (!colLabelMap.get(ck) && cl)) colLabelMap.set(ck, cl)
    }
    const rowBuckets = sortBucketItems([...rowLabelMap].map(([key, label]) => ({ key, label })))
    const columnBuckets = sortBucketItems([...colLabelMap].map(([key, label]) => ({ key, label })))
    const cellKeyOf = (row: Record<string, any>) => `${row.row_key}::${row.col_key}`

    const baseDenom = toSafeCount(input.baselineSource?.sampledUsers)
    const baseCounts = sumCountsByKey(rows, PORTRAIT_BASELINE_CROWD_ID, cellKeyOf)
    const baseRatioMap = new Map<string, number>()
    for (const rb of rowBuckets) {
      for (const cb of columnBuckets) {
        const ck = `${rb.key}::${cb.key}`
        baseRatioMap.set(ck, computeRatio(baseCounts.get(ck) || 0, baseDenom))
      }
    }

    const series = sources.map(s => {
      const denominator = toSafeCount(s.sampledUsers)
      const counts = sumCountsByKey(rows, s.crowdId, cellKeyOf)
      const cellValues: Record<string, IPortraitMetricValue> = {}
      for (const rb of rowBuckets) {
        for (const cb of columnBuckets) {
          const ck = `${rb.key}::${cb.key}`
          const count = counts.get(ck) || 0
          const ratio = computeRatio(count, denominator)
          const tgi = enableTgi && denominator > 0 ? computeTgi(ratio, baseRatioMap.get(ck)) : null
          cellValues[ck] = { count, ratio, tgi }
        }
      }
      return {
        crowdId: s.crowdId,
        name: s.name,
        role: s.role,
        totalUsers: toSafeCount(s.totalUsers),
        sampledUsers: toSafeCount(s.sampledUsers),
        denominator,
        lowSample: denominator < PORTRAIT_LOW_SAMPLE_THRESHOLD,
        values: {},
        cellValues,
      }
    })

    let baselineSummary: IPortraitDimensionResult['baselineSummary']
    if (hasBaselineSource && input.baselineSource) {
      const cellValues: Record<string, IPortraitMetricValue> = {}
      for (const rb of rowBuckets) {
        for (const cb of columnBuckets) {
          const ck = `${rb.key}::${cb.key}`
          const count = baseCounts.get(ck) || 0
          cellValues[ck] = { count, ratio: computeRatio(count, baseDenom), tgi: null }
        }
      }
      baselineSummary = buildBaselineSummary(baseDenom, {}, cellValues)
    }

    const result: IPortraitDimensionResult = {
      dimensionId: dimension.id,
      kind: dimension.kind,
      title,
      buckets: [],
      rowBuckets,
      columnBuckets,
      series,
      ratioBaseLabel: '占该人群总人数',
      ratiosMayExceedTotal: false,
      bucketsTruncated: false,
      ...profileAsOfExtra,
    }
    if (baselineSummary) result.baselineSummary = baselineSummary
    return result
  }

  const { buckets, truncated } = selectOneDimBuckets(rows, targetCrowdId)
  const isTriggeredMode = dimension.kind === 'BEHAVIOR'
    && dimension.behaviorMode === 'EVENT_PROPERTY'
    && dimension.valueMode !== 'REACH'

  let ratioBaseLabel = '占该人群总人数'
  let ratiosMayExceedTotal = false
  if (dimension.kind === 'BEHAVIOR' && dimension.behaviorMode === 'BEHAVIOR_METRIC') {
    ratioBaseLabel = '占该人群总人数（未触发用户按 0 计入）'
  } else if (isTriggeredMode) {
    ratioBaseLabel = '占该人群触发该事件的用户数'
  } else if (dimension.kind === 'BEHAVIOR' && dimension.behaviorMode === 'EVENT_PROPERTY' && dimension.valueMode === 'REACH') {
    ratioBaseLabel = '占该人群总人数（同一用户可属于多个分组，各组占比之和可能超过100%）'
    ratiosMayExceedTotal = true
  }

  const bucketKeyOf = (row: Record<string, any>) => String(row.bucket_key)
  const baseDenom = isTriggeredMode
    ? triggeredUsersForCrowd(rows, PORTRAIT_BASELINE_CROWD_ID)
    : toSafeCount(input.baselineSource?.sampledUsers)
  const baseCounts = sumCountsByKey(rows, PORTRAIT_BASELINE_CROWD_ID, bucketKeyOf)
  const baseRatioMap = new Map<string, number>()
  for (const bucket of buckets) {
    baseRatioMap.set(bucket.key, computeRatio(baseCounts.get(bucket.key) || 0, baseDenom))
  }

  const series = sources.map(s => {
    const sampledUsers = toSafeCount(s.sampledUsers)
    const triggeredUsers = isTriggeredMode ? triggeredUsersForCrowd(rows, s.crowdId) : undefined
    const denominator = isTriggeredMode ? (triggeredUsers as number) : sampledUsers
    const counts = sumCountsByKey(rows, s.crowdId, bucketKeyOf)
    const values: Record<string, IPortraitMetricValue> = {}

    for (const bucket of buckets) {
      const count = counts.get(bucket.key) || 0
      const ratio = computeRatio(count, denominator)
      const tgi = enableTgi && denominator > 0 ? computeTgi(ratio, baseRatioMap.get(bucket.key)) : null
      if (isTriggeredMode) {
        values[bucket.key] = { count, ratio, crowdRatio: computeRatio(count, sampledUsers), tgi }
      } else {
        values[bucket.key] = { count, ratio, tgi }
      }
    }

    const item: Record<string, any> = {
      crowdId: s.crowdId,
      name: s.name,
      role: s.role,
      totalUsers: toSafeCount(s.totalUsers),
      sampledUsers,
      denominator,
      lowSample: denominator < PORTRAIT_LOW_SAMPLE_THRESHOLD,
      values,
    }
    if (isTriggeredMode) item.triggeredUsers = triggeredUsers
    return item as IPortraitDimensionResult['series'][number]
  })

  let baselineSummary: IPortraitDimensionResult['baselineSummary']
  if (hasBaselineSource) {
    const values: Record<string, IPortraitMetricValue> = {}
    for (const bucket of buckets) {
      const count = baseCounts.get(bucket.key) || 0
      const ratio = computeRatio(count, baseDenom)
      if (isTriggeredMode) {
        const baseSampled = toSafeCount(input.baselineSource?.sampledUsers)
        values[bucket.key] = { count, ratio, crowdRatio: computeRatio(count, baseSampled), tgi: null }
      } else {
        values[bucket.key] = { count, ratio, tgi: null }
      }
    }
    baselineSummary = buildBaselineSummary(baseDenom, values)
  }

  const result: IPortraitDimensionResult = {
    dimensionId: dimension.id,
    kind: dimension.kind,
    title,
    buckets,
    series,
    ratioBaseLabel,
    ratiosMayExceedTotal,
    bucketsTruncated: truncated,
    ...profileAsOfExtra,
  }
  if (baselineSummary) result.baselineSummary = baselineSummary
  return result
}

export function pickSignificantFeatures(input: {
  result: IPortraitQueryRes
  targetCrowdId?: string
  minTargetRatio?: number
  minCount?: number
  limit?: number
}): Array<{ dimensionId: string; dimensionTitle: string; bucketLabel: string; ratio: number; baselineRatio: number; tgi: number; count: number }> {
  const result = input?.result
  if (!result || !Array.isArray(result.results)) return []

  const targetCrowdId = input.targetCrowdId
    || (Array.isArray(result.crowdSummaries) ? result.crowdSummaries.find(s => s.role === 'TARGET')?.crowdId : undefined)
  if (!targetCrowdId) return []

  const minTargetRatio = input.minTargetRatio ?? 0.001
  const minCount = input.minCount ?? 10
  const limit = input.limit ?? 10
  if (limit <= 0) return []

  const features: Array<{ dimensionId: string; dimensionTitle: string; bucketLabel: string; ratio: number; baselineRatio: number; tgi: number; count: number }> = []

  for (const dimResult of result.results) {
    if (dimResult.error) continue
    // 显著特征导出只取一维分布的真实业务桶（VALUE/RANGE），跳过交叉维度矩阵
    if (!Array.isArray(dimResult.buckets) || dimResult.buckets.length === 0) continue
    if (dimResult.kind === 'CROSS') continue

    const series = Array.isArray(dimResult.series)
      ? dimResult.series.find(s => s.crowdId === targetCrowdId)
      : undefined
    if (!series || !series.values) continue

    for (const bucket of dimResult.buckets) {
      if (bucket.kind !== 'VALUE' && bucket.kind !== 'RANGE') continue
      const metric = series.values[bucket.key]
      if (!metric) continue
      if (metric.tgi === null || typeof metric.tgi !== 'number' || !Number.isFinite(metric.tgi)) continue

      const ratio = Number(metric.ratio)
      const count = toSafeCount(metric.count)
      if (!Number.isFinite(ratio) || !(ratio >= minTargetRatio) || !(count >= minCount)) continue

      const baseRatioValue = dimResult.baselineSummary?.values?.[bucket.key]?.ratio
      const baselineRatio = typeof baseRatioValue === 'number' && Number.isFinite(baseRatioValue) ? baseRatioValue : 0

      features.push({
        dimensionId: dimResult.dimensionId,
        dimensionTitle: dimResult.title,
        bucketLabel: bucket.label,
        ratio,
        baselineRatio,
        tgi: metric.tgi,
        count,
      })
    }
  }

  features.sort((a, b) => {
    if (a.tgi !== b.tgi) return b.tgi - a.tgi
    if (a.count !== b.count) return b.count - a.count
    const dimCmp = compareStrings(a.dimensionId, b.dimensionId)
    return dimCmp !== 0 ? dimCmp : compareStrings(a.bucketLabel, b.bucketLabel)
  })

  return features.slice(0, Math.floor(limit))
}

interface IBucketRangeBounds {
  min: number | null
  max: number | null
}

function boundsMapFromBuckets(buckets?: IUserPropertyNumericBucket[]): Record<string, IBucketRangeBounds> {
  const map: Record<string, IBucketRangeBounds> = {}
  if (!Array.isArray(buckets)) return map
  buckets.forEach((b, i) => {
    map[`r_${i}`] = { min: b.min ?? null, max: b.max ?? null }
  })
  return map
}

function attachRangesToDefs(
  defs: IPortraitBucketDef[] | undefined,
  map: Record<string, IBucketRangeBounds>,
): IPortraitBucketDef[] | undefined {
  if (!defs) return defs
  return defs.map(def => {
    if (def.kind === 'RANGE' && Object.prototype.hasOwnProperty.call(map, def.key)) {
      return { ...def, range: map[def.key] }
    }
    return def
  })
}

function oneDimConfigBuckets(
  dimension: PortraitDimensionConfig,
  resolvedNumericBuckets?: Record<string, IUserPropertyNumericBucket[]>,
): IUserPropertyNumericBucket[] | undefined {
  if (dimension.kind === 'PROPERTY') {
    const mode = dimension.numericMode || 'DEFAULT'
    if (mode === 'CUSTOM') return dimension.numericBuckets || []
    if (mode === 'DEFAULT') return resolvedNumericBuckets?.[dimension.id]
    return undefined
  }
  if (dimension.kind === 'BEHAVIOR' && dimension.behaviorMode === 'BEHAVIOR_METRIC') {
    const mode = dimension.numericMode || 'DEFAULT'
    if (mode === 'CUSTOM') return dimension.numericBuckets || []
    if (mode === 'DEFAULT') return resolvedNumericBuckets?.[dimension.id]
  }
  return undefined
}

function crossAxisConfigBuckets(
  axis: { numericMode?: string; numericBuckets?: IUserPropertyNumericBucket[] },
  resolvedAxis?: IUserPropertyNumericBucket[],
): IUserPropertyNumericBucket[] | undefined {
  const mode = axis.numericMode || 'DEFAULT'
  if (mode === 'CUSTOM') return axis.numericBuckets || []
  if (mode === 'DEFAULT') return resolvedAxis
  return undefined
}

export function attachBucketRanges(
  result: IPortraitDimensionResult,
  dimension: PortraitDimensionConfig,
  resolvedNumericBuckets?: Record<string, IUserPropertyNumericBucket[]>,
): IPortraitDimensionResult {
  if (dimension.kind === 'CROSS') {
    const next: IPortraitDimensionResult = { ...result }
    if (result.rowBuckets) {
      const rowMap = boundsMapFromBuckets(
        crossAxisConfigBuckets(dimension.rowProperty, resolvedNumericBuckets?.[`${dimension.id}:row`]),
      )
      next.rowBuckets = attachRangesToDefs(result.rowBuckets, rowMap)
    }
    if (result.columnBuckets) {
      const colMap = boundsMapFromBuckets(
        crossAxisConfigBuckets(dimension.columnProperty, resolvedNumericBuckets?.[`${dimension.id}:column`]),
      )
      next.columnBuckets = attachRangesToDefs(result.columnBuckets, colMap)
    }
    return next
  }

  const effectiveBuckets = oneDimConfigBuckets(dimension, resolvedNumericBuckets)
  const map = boundsMapFromBuckets(effectiveBuckets)
  if (!Array.isArray(effectiveBuckets) || effectiveBuckets.length === 0) {
    return { ...result, buckets: attachRangesToDefs(result.buckets, map) || [] }
  }

  const baseBuckets = Array.isArray(result.buckets) ? result.buckets : []
  const presentKeys = new Set(baseBuckets.map(b => b.key))
  const missingKeys: string[] = []
  const missingDefs: Array<{ key: string; label: string }> = []
  effectiveBuckets.forEach((b, i) => {
    const key = `r_${i}`
    if (!presentKeys.has(key)) {
      missingKeys.push(key)
      missingDefs.push({ key, label: numericRangeLabel(b) })
    }
  })

  const sortedDefs = sortBucketItems([...baseBuckets, ...missingDefs])
  const nextBuckets = attachRangesToDefs(sortedDefs, map) || []
  const nextSeries = (Array.isArray(result.series) ? result.series : []).map(s => {
    if (!s) return s
    const values = { ...(s.values || {}) }
    for (const key of missingKeys) {
      if (values[key] !== undefined) continue
      const baseRatio = result.baselineSummary?.values?.[key]?.ratio
      values[key] = {
        count: 0,
        ratio: 0,
        tgi: typeof baseRatio === 'number' && baseRatio > 0 ? computeTgi(0, baseRatio) : null,
      }
    }
    return { ...s, values }
  })

  const next: IPortraitDimensionResult = { ...result, buckets: nextBuckets, series: nextSeries }
  if (result.baselineSummary) {
    const baseValues = { ...(result.baselineSummary.values || {}) }
    for (const key of missingKeys) {
      if (baseValues[key] === undefined) {
        baseValues[key] = { count: 0, ratio: 0, tgi: null }
      }
    }
    next.baselineSummary = { ...result.baselineSummary, values: baseValues }
  }
  return next
}

function numericRangeLabel(bucket: IUserPropertyNumericBucket): string {
  return bucket.label?.trim() || `[${bucket.min ?? '-∞'}, ${bucket.max ?? '+∞'})`
}
