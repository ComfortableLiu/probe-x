import { Injectable } from '@nestjs/common'
import type { ClickHouseSettings } from '@clickhouse/client'
import { v4 as uuidv4 } from 'uuid'
import { MetaPropertyType } from '@probe-x/shared-types/src'
import type {
  IPortraitCrowdSummary,
  IPortraitDimensionResult,
  IPortraitQueryReq,
  IPortraitQueryRes,
  IPortraitCrossDimension,
  IUser,
  IUserPropertyNumericBucket,
  PortraitDimensionConfig,
  PortraitTgiBaselineSource,
} from '@probe-x/shared-types/src'
import {
  BusinessException,
  ClickHouseService,
} from '@probe-x/shared-utils/src/lib/backend-common'
import { UserPortraitAudienceService } from './audience.service'
import {
  PORTRAIT_CH_SETTINGS,
  toArray,
  toBusinessError,
} from './access'
import {
  PORTRAIT_BASELINE_CROWD_ID,
  generateDimensionCrossTopPrequerySql,
  generateDimensionDistributionSql,
  generateDimensionQuantilePrequerySql,
  validatePortraitQueryInput,
} from './portrait-dimension-sql-builder'
import type { ICrowdSqlSource } from './portrait-dimension-sql-builder'
import {
  assembleDimensionResult,
  attachBucketRanges,
  getDimensionTitle,
} from './portrait-result-assembler'
import {
  buildDefaultNumericBuckets,
  createSqlSession,
  getYesterdayDateStr,
  pickUsedParams,
} from './portrait-sql-utils'

export { PORTRAIT_CH_SETTINGS }

export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit < 1) {
    throw new Error('并发度 limit 必须是大于等于 1 的数字')
  }
  const list = Array.isArray(items) ? items : []
  if (list.length === 0) return []

  const results = new Array<R>(list.length)
  let nextIndex = 0
  const workerCount = Math.min(Math.floor(limit), list.length)
  const runners = Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex++
      if (index >= list.length) return
      results[index] = await worker(list[index])
    }
  })
  await Promise.all(runners)
  return results
}

interface ISizeTarget {
  userSetSql: string
  unsampledUserSetSql: string
  totalUsers: number
  sampledUsers: number
}

interface IQueryCrowdEntry extends ISizeTarget {
  crowdId: string
  name: string
  role: 'TARGET' | 'COMPARISON'
  source: IPortraitQueryReq['target']
  warning?: string
}

function toNumArray(v: unknown): number[] {
  return Array.isArray(v)
    ? v.filter(x => x !== null && x !== undefined && x !== '').map(Number).filter(n => Number.isFinite(n))
    : []
}

function isNumericUserProp(propertyType: unknown): boolean {
  return propertyType === MetaPropertyType.NUMBER || propertyType === MetaPropertyType.FLOAT
}

@Injectable()
export class UserPortraitService {
  constructor(
    private readonly clickhouseService: ClickHouseService,
    private readonly audienceService: UserPortraitAudienceService,
  ) {}

  async query(req: IPortraitQueryReq, user: IUser, chSettings?: ClickHouseSettings): Promise<IPortraitQueryRes> {
    if (!req || typeof req !== 'object' || Array.isArray(req)) {
      throw new BusinessException('查询参数不能为空')
    }
    if (req.appId !== undefined && (typeof req.appId !== 'string' || !req.appId.trim())) {
      throw new BusinessException('appId 必须是非空字符串')
    }
    const appId = typeof req.appId === 'string' ? req.appId.trim() : undefined
    const settings = chSettings || PORTRAIT_CH_SETTINGS

    const meta = await this.audienceService.prepareMeta(appId)
    try {
      validatePortraitQueryInput(req, meta.userMetaMap, meta.eventMetaMap)
    } catch (err) {
      throw toBusinessError(err)
    }

    const sampleRate = req.sampleRate === undefined ? 1 : req.sampleRate
    const enableTgi = Boolean(req.enableTgi)
    const baselineSource: PortraitTgiBaselineSource = req.tgiBaseline || { type: 'ALL' }
    const yesterday = getYesterdayDateStr()
    const comparisons = req.comparisons || []

    const allSources = [
      req.target,
      ...comparisons,
      ...(enableTgi ? [baselineSource] : []),
    ]
    const { map: segmentMap, isAdmin } = await this.audienceService.prefetchSegments(allSources, user)

    const session = createSqlSession()
    const resolveCtx = {
      userMetaMap: meta.userMetaMap,
      eventMetaMap: meta.eventMetaMap,
      segmentMap,
      isAdmin,
      user,
    }
    const resolveOpts = { appId, profileAsOf: req.profileAsOf, sampleRate }

    let targetResolved
    try {
      targetResolved = this.audienceService.resolveSourceUserSet(req.target, resolveOpts, session, resolveCtx)
    } catch (err) {
      throw toBusinessError(err)
    }
    const targetName = '目标人群' + (targetResolved.segment?.name ? `（${targetResolved.segment.name}）` : '')

    const comparisonEntries: IQueryCrowdEntry[] = comparisons.map((src, i) => {
      const res = this.audienceService.resolveSourceUserSet(src, resolveOpts, session, resolveCtx)
      return {
        crowdId: `comparison_${i}`,
        name: `对比人群${i + 1}` + (res.segment?.name ? `（${res.segment.name}）` : ''),
        role: 'COMPARISON',
        source: src,
        userSetSql: res.userSetSql,
        unsampledUserSetSql: res.unsampledUserSetSql,
        ...(res.warning ? { warning: res.warning } : {}),
        totalUsers: 0,
        sampledUsers: 0,
      }
    })

    let baselineResolved: { userSetSql: string; unsampledUserSetSql: string } | undefined
    if (enableTgi) {
      baselineResolved = this.audienceService.resolveSourceUserSet(baselineSource, resolveOpts, session, resolveCtx)
    }

    const targetEntry: IQueryCrowdEntry = {
      crowdId: 'target',
      name: targetName,
      role: 'TARGET',
      source: req.target,
      userSetSql: targetResolved.userSetSql,
      unsampledUserSetSql: targetResolved.unsampledUserSetSql,
      ...(targetResolved.warning ? { warning: targetResolved.warning } : {}),
      totalUsers: 0,
      sampledUsers: 0,
    }
    const nonBaselineEntries = [targetEntry, ...comparisonEntries]

    const baselineSizeEntry: ISizeTarget | undefined = baselineResolved
      ? { unsampledUserSetSql: baselineResolved.unsampledUserSetSql, userSetSql: baselineResolved.userSetSql, totalUsers: 0, sampledUsers: 0 }
      : undefined
    const sizeEntries: ISizeTarget[] = baselineSizeEntry
      ? [...nonBaselineEntries, baselineSizeEntry]
      : nonBaselineEntries

    const sized = await mapWithConcurrency(sizeEntries, 4, async entry => {
      const totalSql = `SELECT count() AS cnt FROM (${entry.unsampledUserSetSql}) AS c`
      const totalPromise = this.clickhouseService.query<{ cnt?: unknown }>(
        totalSql,
        pickUsedParams(totalSql, session.params),
        settings,
      ).then(rows => Number(toArray(rows)[0]?.cnt || 0))

      if (sampleRate === 1) {
        const totalUsers = await totalPromise
        return { totalUsers, sampledUsers: totalUsers }
      }

      const sampledSql = `SELECT count() AS cnt FROM (${entry.userSetSql}) AS c`
      const [totalUsers, sampledUsers] = await Promise.all([
        totalPromise,
        this.clickhouseService.query<{ cnt?: unknown }>(
          sampledSql,
          pickUsedParams(sampledSql, session.params),
          settings,
        ).then(rows => Number(toArray(rows)[0]?.cnt || 0)),
      ])
      return { totalUsers, sampledUsers }
    })
    sized.forEach((s, idx) => {
      sizeEntries[idx].totalUsers = s.totalUsers
      sizeEntries[idx].sampledUsers = s.sampledUsers
    })

    const crowdSummaries: IPortraitCrowdSummary[] = nonBaselineEntries.map(e => ({
      crowdId: e.crowdId,
      name: e.name,
      role: e.role,
      source: e.source,
      totalUsers: e.totalUsers,
      sampledUsers: e.sampledUsers,
      ...(e.warning ? { warning: e.warning } : {}),
    }))
    const assemblerSources = nonBaselineEntries.map(e => ({
      crowdId: e.crowdId,
      name: e.name,
      role: e.role,
      totalUsers: e.totalUsers,
      sampledUsers: e.sampledUsers,
    }))
    let baselineSummaryInfo: { name: string; totalUsers: number; sampledUsers: number } | undefined
    if (baselineSizeEntry) {
      baselineSummaryInfo = {
        name: '基准人群',
        totalUsers: baselineSizeEntry.totalUsers,
        sampledUsers: baselineSizeEntry.sampledUsers,
      }
    }

    const baseResponse = {
      queryId: uuidv4(),
      updateTime: new Date().toISOString(),
      appId,
      dataEndDate: yesterday,
      profileAsOf: req.profileAsOf,
      sampleRate,
      tgiEnabled: enableTgi,
      crowdSummaries,
    }

    if (targetEntry.sampledUsers === 0) {
      const results: IPortraitDimensionResult[] = req.dimensions.map(d => ({
        dimensionId: d.id,
        kind: d.kind,
        title: getDimensionTitle(d),
        buckets: [],
        ...(d.kind === 'CROSS' ? { rowBuckets: [], columnBuckets: [] } : {}),
        series: assemblerSources.map(s => ({
          crowdId: s.crowdId,
          name: s.name,
          role: s.role,
          totalUsers: s.totalUsers,
          sampledUsers: s.sampledUsers,
          denominator: 0,
          values: {},
          ...(d.kind === 'CROSS' ? { cellValues: {} } : {}),
        })),
        ratioBaseLabel: '',
        ratiosMayExceedTotal: d.kind === 'BEHAVIOR' && d.behaviorMode === 'EVENT_PROPERTY' && d.valueMode === 'REACH',
        bucketsTruncated: false,
        ...(enableTgi ? { baselineSummary: { denominator: 0, values: {}, ...(d.kind === 'CROSS' ? { cellValues: {} } : {}) } } : {}),
      }))
      return { ...baseResponse, results }
    }

    const targetUserSetSql = targetEntry.userSetSql
    const resolvedNumericBuckets: Record<string, IUserPropertyNumericBucket[]> = {}
    const resolvedCrossAxes: Record<string, { rowKeys: string[]; columnKeys: string[] }> = {}
    const preErrors: Record<string, string> = {}

    await mapWithConcurrency(req.dimensions, 4, async d => {
      try {
        const gen = generateDimensionQuantilePrequerySql(d, targetUserSetSql, {
          appId,
          defaultProfileAsOf: req.profileAsOf,
          userMeta: meta.userMetaMap,
          eventMeta: meta.eventMetaMap,
          session,
          maxEndDate: yesterday,
        })
        if (!gen) return
        if (gen.error) throw new BusinessException(gen.error)

        const rows = toArray(await this.clickhouseService.query<Record<string, unknown>>(
          gen.sql,
          gen.params,
          settings,
        ))
        const r0 = rows[0] || {}

        if (d.kind === 'PROPERTY') {
          const prop = meta.userMetaMap.get(d.propertyName)
          if (prop && isNumericUserProp(prop.propertyType) && (d.numericMode || 'DEFAULT') === 'DEFAULT') {
            resolvedNumericBuckets[d.id] = buildDefaultNumericBuckets(toNumArray(r0.q0), {
              integerOnly: prop.propertyType === MetaPropertyType.NUMBER,
            })
          }
        } else if (d.kind === 'BEHAVIOR' && d.behaviorMode === 'BEHAVIOR_METRIC') {
          if ((d.numericMode || 'DEFAULT') === 'DEFAULT') {
            resolvedNumericBuckets[d.id] = d.metric === 'COUNT'
              ? buildDefaultNumericBuckets(toNumArray(r0.q0), { nonNegativeInteger: true })
              : buildDefaultNumericBuckets(toNumArray(r0.q0), {})
          }
        } else if (d.kind === 'CROSS') {
          const rowMeta = meta.userMetaMap.get(d.rowProperty.propertyName)
          const colMeta = meta.userMetaMap.get(d.columnProperty.propertyName)
          if (rowMeta && isNumericUserProp(rowMeta.propertyType) && (d.rowProperty.numericMode || 'DEFAULT') === 'DEFAULT') {
            resolvedNumericBuckets[`${d.id}:row`] = buildDefaultNumericBuckets(toNumArray(r0.q0), {
              integerOnly: rowMeta.propertyType === MetaPropertyType.NUMBER,
            })
          }
          if (colMeta && isNumericUserProp(colMeta.propertyType) && (d.columnProperty.numericMode || 'DEFAULT') === 'DEFAULT') {
            resolvedNumericBuckets[`${d.id}:column`] = buildDefaultNumericBuckets(toNumArray(r0.q1), {
              integerOnly: colMeta.propertyType === MetaPropertyType.NUMBER,
            })
          }
        }
      } catch (err) {
        preErrors[d.id] = toBusinessError(err).message
      }
    })

    const crossDims = req.dimensions.filter((d): d is IPortraitCrossDimension => d.kind === 'CROSS' && !preErrors[d.id])
    await mapWithConcurrency(crossDims, 4, async d => {
      try {
        const res = generateDimensionCrossTopPrequerySql(d, targetUserSetSql, {
          appId,
          defaultProfileAsOf: req.profileAsOf,
          userMeta: meta.userMetaMap,
          session,
          resolvedNumericBuckets,
        })
        if (res.error || !res.sql) throw new BusinessException(res.error || '生成交叉 Top 预查询 SQL 为空')

        const rows = toArray(await this.clickhouseService.query<{
          axis?: unknown
          bucket_key?: unknown
        }>(res.sql, res.params, settings))
        const rowKeys: string[] = []
        const columnKeys: string[] = []
        for (const row of rows) {
          if (row?.axis === 'row') rowKeys.push(String(row.bucket_key))
          else if (row?.axis === 'column') columnKeys.push(String(row.bucket_key))
        }
        resolvedCrossAxes[d.id] = { rowKeys, columnKeys }
      } catch (err) {
        preErrors[d.id] = toBusinessError(err).message
      }
    })

    const icSources: ICrowdSqlSource[] = nonBaselineEntries.map(e => ({
      crowdId: e.crowdId,
      userSetSql: e.userSetSql,
    }))
    const baselineIcSource: ICrowdSqlSource | undefined = enableTgi && baselineResolved
      ? { crowdId: PORTRAIT_BASELINE_CROWD_ID, userSetSql: baselineResolved.userSetSql }
      : undefined

    const results = await mapWithConcurrency(req.dimensions, 4, async d => {
      if (preErrors[d.id]) return this.buildErrorDimensionResult(d, preErrors[d.id])
      try {
        const sqlRes = generateDimensionDistributionSql(d, {
          sources: icSources,
          baselineSource: baselineIcSource,
          defaultProfileAsOf: req.profileAsOf,
          appId,
          userMeta: meta.userMetaMap,
          eventMeta: meta.eventMetaMap,
          session,
          resolvedNumericBuckets,
          resolvedCrossAxes,
          maxEndDate: yesterday,
        })
        if (sqlRes.error || !sqlRes.sql) throw new BusinessException(sqlRes.error || '生成画像 SQL 为空')

        const rows = toArray(await this.clickhouseService.query<Record<string, unknown>>(
          sqlRes.sql,
          sqlRes.params,
          settings,
        ))
        const assembled = attachBucketRanges(assembleDimensionResult({
          dimension: d,
          rows,
          sources: assemblerSources,
          baselineSource: enableTgi ? baselineSummaryInfo : undefined,
          enableTgi,
        }), d, resolvedNumericBuckets)
        assembled.dimensionId = d.id
        assembled.kind = d.kind
        return assembled
      } catch (err) {
        const msg = toBusinessError(err).message
        console.error('[user-portrait] 维度查询失败', d.id, msg)
        return this.buildErrorDimensionResult(d, msg)
      }
    })

    return { ...baseResponse, results }
  }

  private buildErrorDimensionResult(d: PortraitDimensionConfig, error: string): IPortraitDimensionResult {
    return {
      dimensionId: d.id,
      kind: d.kind,
      title: getDimensionTitle(d),
      buckets: [],
      ...(d.kind === 'CROSS' ? { rowBuckets: [], columnBuckets: [] } : {}),
      series: [],
      ratioBaseLabel: '',
      ratiosMayExceedTotal: false,
      bucketsTruncated: false,
      error,
    }
  }
}
