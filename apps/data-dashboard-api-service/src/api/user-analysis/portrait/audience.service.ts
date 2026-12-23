import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import type {
  IUser,
  IUserPropertyListItem,
  IUserPortraitAppItem,
  IAudienceEstimateReq,
  IAudienceEstimateRes,
  IAudienceUsersReq,
  IAudienceUsersRes,
  IPortraitAudienceUser,
  PortraitAudienceSource,
  PortraitTgiBaselineSource,
} from '@probe-x/shared-types/src'
import {
  ClickHouseService,
  UserPortraitSegmentEntity,
} from '@probe-x/shared-utils/src/lib/backend-common'
import { AuthorizationService } from '../../../service/authorization.service'
import { PortraitMetadataService } from './metadata.service'
import {
  canViewOwnedResource,
  normalizePage,
  PORTRAIT_CH_SETTINGS,
  toArray,
  toBusinessError,
} from './access'
import {
  buildEventMetaMap,
  buildRuleUserSetSubquery,
  buildUserMetaMap,
} from './audience-rule-sql-builder'
import {
  addCalendarDays,
  bindParam,
  buildBaseUsersSubquery,
  buildSampledUserSetSubquery,
  createSqlSession,
  getYesterdayDateStr,
  isValidDateOnly,
  pickUsedParams,
  TIMEZONE,
} from './portrait-sql-utils'
import type { IEventPropertyMeta, ISqlSession } from './portrait-sql-utils'

export interface IPortraitResolvedUserSet {
  userSetSql: string
  unsampledUserSetSql: string
  name: string
  source: PortraitAudienceSource
  warning?: string
  segmentTotalUsers?: number
}

interface IAudienceResolveContext {
  userMetaMap: Map<string, IUserPropertyListItem>
  eventMetaMap: Map<string, IEventPropertyMeta>
  segmentMap: Map<string, UserPortraitSegmentEntity>
  isAdmin: boolean
  user: IUser
}

interface IAudienceCommonOpts {
  appId?: string
  profileAsOf?: string
  sampleRate: number
}

function assertValidSampleRate(sampleRate: unknown): asserts sampleRate is number {
  if (typeof sampleRate !== 'number' || !Number.isFinite(sampleRate) || sampleRate <= 0 || sampleRate > 1) {
    throw toBusinessError(new Error('抽样比例必须在 0 到 100% 之间'))
  }
}

function parseProfileJson(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      return {}
    }
  }
  return {}
}

@Injectable()
export class UserPortraitAudienceService {
  constructor(
    private readonly clickhouseService: ClickHouseService,
    private readonly metadataService: PortraitMetadataService,
    @InjectRepository(UserPortraitSegmentEntity) private readonly segmentRepo: Repository<UserPortraitSegmentEntity>,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async listApps(): Promise<IUserPortraitAppItem[]> {
    const rows = toArray(await this.clickhouseService.query<{
      app_id?: unknown
      web_sites?: unknown
    }>(
      'SELECT app_id, groupUniqArray(web_site) AS web_sites FROM probe_x.users GROUP BY app_id ORDER BY app_id',
      undefined,
      PORTRAIT_CH_SETTINGS,
    ))
    return rows.map(row => ({
      appId: String(row?.app_id ?? ''),
      webSites: Array.isArray(row?.web_sites) ? row.web_sites.map(String) : [],
    }))
  }

  async prepareMeta(appId?: string): Promise<{
    userMetaList: IUserPropertyListItem[]
    userMetaMap: Map<string, IUserPropertyListItem>
    eventMetaList: IEventPropertyMeta[]
    eventMetaMap: Map<string, IEventPropertyMeta>
  }> {
    const [userMetaList, eventMetaList] = await Promise.all([
      this.metadataService.getUserMetaList(appId),
      this.metadataService.getEventMetaList(),
    ])
    const safeUserList = Array.isArray(userMetaList) ? userMetaList : []
    const safeEventList = Array.isArray(eventMetaList) ? eventMetaList : []
    return {
      userMetaList: safeUserList,
      userMetaMap: buildUserMetaMap(safeUserList),
      eventMetaList: safeEventList,
      eventMetaMap: buildEventMetaMap(safeEventList),
    }
  }

  async prefetchSegments(
    sources: Array<PortraitAudienceSource | PortraitTgiBaselineSource | undefined>,
    user: IUser,
  ): Promise<{ map: Map<string, UserPortraitSegmentEntity>; isAdmin: boolean }> {
    const ids = Array.from(new Set(
      (Array.isArray(sources) ? sources : [])
        .filter(s => s && s.type === 'SEGMENT')
        .map(s => (s as { segmentId?: unknown }).segmentId)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
    ))
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    const list = ids.length > 0
      ? toArray(await this.segmentRepo.find({ where: { segmentId: In(ids), isDeleted: false } }))
      : []
    const map = new Map<string, UserPortraitSegmentEntity>()
    for (const entity of list) {
      if (entity && entity.segmentId) map.set(entity.segmentId, entity)
    }
    return { map, isAdmin }
  }

  resolveSourceUserSet(
    source: PortraitAudienceSource | { type: 'ALL' },
    opts: IAudienceCommonOpts,
    session: ISqlSession,
    ctx: IAudienceResolveContext,
  ): {
    userSetSql: string
    unsampledUserSetSql: string
    segment?: UserPortraitSegmentEntity
    warning?: string
  } {
    assertValidSampleRate(opts?.sampleRate)
    if (!source || typeof source.type !== 'string') {
      throw toBusinessError(new Error('不支持的人群来源类型'))
    }

    try {
      if (source.type === 'RULE') {
        const unsampledUserSetSql = buildRuleUserSetSubquery({
          rule: source.rule,
          appId: opts.appId,
          profileAsOf: opts.profileAsOf,
          maxEndDate: getYesterdayDateStr(),
        }, ctx.userMetaMap, ctx.eventMetaMap, session)
        const userSetSql = buildSampledUserSetSubquery(unsampledUserSetSql, opts.sampleRate, session)
        return { userSetSql, unsampledUserSetSql }
      }

      if (source.type === 'SEGMENT') {
        const segment = ctx.segmentMap.get(source.segmentId)
        if (!segment) {
          throw toBusinessError(new Error(`分群不存在或已被删除：${source.segmentId}`))
        }
        if (!canViewOwnedResource(segment, ctx.user, ctx.isAdmin)) {
          throw toBusinessError(new Error('无权限查看该分群'))
        }
        if (!segment.snapshotId) {
          throw toBusinessError(new Error('分群尚未生成可用成员快照，请先计算分群'))
        }
        const segParam = bindParam(session, 'segment_id', segment.segmentId || source.segmentId, 'String')
        const snapParam = bindParam(session, 'snapshot_id', segment.snapshotId, 'String')
        const unsampledUserSetSql = `SELECT concat(app_id, '|', user_id) AS user_key, concat(web_site, '|', user_id) AS event_match_key, app_id, user_id, web_site FROM probe_x.user_portrait_segment_members WHERE segment_id = ${segParam} AND snapshot_id = ${snapParam} GROUP BY user_key, event_match_key, app_id, user_id, web_site`
        const userSetSql = buildSampledUserSetSubquery(unsampledUserSetSql, opts.sampleRate, session)
        const warning = segment.status !== 'READY'
          ? '分群正在重算或上次重算未成功，本次使用最近一次可用成员快照'
          : undefined
        return { userSetSql, unsampledUserSetSql, segment, ...(warning ? { warning } : {}) }
      }

      if (source.type === 'ALL') {
        const unsampledUserSetSql = buildBaseUsersSubquery({
          appId: opts.appId,
          profileAsOf: opts.profileAsOf,
        }, session)
        const userSetSql = buildSampledUserSetSubquery(unsampledUserSetSql, opts.sampleRate, session)
        return { userSetSql, unsampledUserSetSql }
      }

      throw toBusinessError(new Error('不支持的人群来源类型'))
    } catch (err) {
      throw toBusinessError(err)
    }
  }

  async estimate(data: IAudienceEstimateReq, user: IUser): Promise<IAudienceEstimateRes> {
    const { appId, profileAsOf, sampleRate } = this.validateEstimateOrUsersInput(data)
    const meta = await this.prepareMeta(appId)
    const { map: segmentMap, isAdmin } = await this.prefetchSegments([data.source], user)
    const session = createSqlSession()
    const resolved = this.resolveSourceUserSet(
      data.source,
      { appId, profileAsOf, sampleRate },
      session,
      {
        userMetaMap: meta.userMetaMap,
        eventMetaMap: meta.eventMetaMap,
        segmentMap,
        isAdmin,
        user,
      },
    )

    const totalSql = `SELECT count() AS cnt FROM (${resolved.unsampledUserSetSql}) AS cnt_u`
    const totalPromise = this.clickhouseService.query<{ cnt?: unknown }>(
      totalSql,
      pickUsedParams(totalSql, session.params),
      PORTRAIT_CH_SETTINGS,
    ).then(rows => Number(toArray(rows)[0]?.cnt || 0))

    if (sampleRate < 1) {
      const sampledSql = `SELECT count() AS cnt FROM (${resolved.userSetSql}) AS cnt_u`
      const [totalUsers, sampledUsers] = await Promise.all([
        totalPromise,
        this.clickhouseService.query<{ cnt?: unknown }>(
          sampledSql,
          pickUsedParams(sampledSql, session.params),
          PORTRAIT_CH_SETTINGS,
        ).then(rows => Number(toArray(rows)[0]?.cnt || 0)),
      ])
      return { totalUsers, sampledUsers, sampleRate }
    }

    const totalUsers = await totalPromise
    return { totalUsers, sampledUsers: totalUsers, sampleRate }
  }

  async queryUsers(data: IAudienceUsersReq, user: IUser): Promise<IAudienceUsersRes> {
    const { appId, profileAsOf, sampleRate } = this.validateEstimateOrUsersInput(data)
    const { page, pageSize } = normalizePage(data.page, data.pageSize, 100)
    const offset = (page - 1) * pageSize

    const meta = await this.prepareMeta(appId)
    const { map: segmentMap, isAdmin } = await this.prefetchSegments([data.source], user)
    const session = createSqlSession()
    const resolved = this.resolveSourceUserSet(
      data.source,
      { appId, profileAsOf, sampleRate },
      session,
      {
        userMetaMap: meta.userMetaMap,
        eventMetaMap: meta.eventMetaMap,
        segmentMap,
        isAdmin,
        user,
      },
    )

    const conditions: string[] = []
    if (profileAsOf !== undefined) {
      const snapshotParam = bindParam(session, 'profile_as_of', `${addCalendarDays(profileAsOf, 1)} 00:00:00.000`, 'String')
      conditions.push(`updated_at < toDateTime64(${snapshotParam}, 3, '${TIMEZONE}')`)
    }
    const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''
    const latestSub = `SELECT app_id, user_id, argMax(profile_json, (updated_at, event_id)) AS profile_json, max(updated_at) AS latest_updated_at FROM \`probe_x\`.\`users\`${where} GROUP BY app_id, user_id`

    const limitParam = bindParam(session, 'page_size', pageSize, 'UInt32')
    const offsetParam = bindParam(session, 'page_offset', offset, 'UInt32')
    const pageSql = `SELECT u.user_id, u.app_id, u.web_site, if(lu.profile_json = '', '', concat(formatDateTime(lu.latest_updated_at, '%Y-%m-%dT%H:%i:%s', 'Asia/Shanghai'), '+08:00')) AS updated_at, lu.profile_json, count() OVER () AS total_count FROM (${resolved.userSetSql}) AS u LEFT JOIN (${latestSub}) AS lu ON u.app_id = lu.app_id AND u.user_id = lu.user_id ORDER BY u.user_id LIMIT ${limitParam} OFFSET ${offsetParam}`

    const rows = toArray(await this.clickhouseService.query<{
      user_id?: unknown
      app_id?: unknown
      web_site?: unknown
      updated_at?: unknown
      profile_json?: unknown
      total_count?: unknown
    }>(
      pageSql,
      pickUsedParams(pageSql, session.params),
      PORTRAIT_CH_SETTINGS,
    ))

    let total = 0
    if (rows.length === 0 && offset > 0) {
      const countSql = `SELECT count() AS cnt FROM (${resolved.userSetSql}) AS cnt_u`
      const countRows = toArray(await this.clickhouseService.query<{ cnt?: unknown }>(
        countSql,
        pickUsedParams(countSql, session.params),
        PORTRAIT_CH_SETTINGS,
      ))
      total = Number(countRows[0]?.cnt || 0)
    } else if (rows.length > 0) {
      total = Number(rows[0].total_count || 0)
    }

    const users: IPortraitAudienceUser[] = rows.map(r => ({
      userId: String(r.user_id ?? ''),
      appId: String(r.app_id ?? ''),
      webSite: String(r.web_site ?? ''),
      updatedAt: r.updated_at ? String(r.updated_at) : '',
      properties: parseProfileJson(r.profile_json),
    }))

    return { total, page, pageSize, users }
  }

  private validateEstimateOrUsersInput(data: IAudienceEstimateReq | IAudienceUsersReq): {
    appId?: string
    profileAsOf?: string
    sampleRate: number
  } {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw toBusinessError(new Error('查询参数不能为空'))
    }
    const source = data.source as unknown as { type?: unknown } | undefined
    if (!source || typeof source !== 'object' || (source.type !== 'RULE' && source.type !== 'SEGMENT')) {
      throw toBusinessError(new Error('预估人群来源必须是指定规则或分群'))
    }
    let appId: string | undefined
    if (data.appId !== undefined) {
      if (typeof data.appId !== 'string' || !data.appId.trim()) {
        throw toBusinessError(new Error('appId 必须是非空字符串'))
      }
      appId = data.appId.trim()
    }
    const profileAsOf = data.profileAsOf
    if (profileAsOf !== undefined && !isValidDateOnly(profileAsOf)) {
      throw toBusinessError(new Error('profileAsOf 必须是合法的 YYYY-MM-DD 日期'))
    }
    const sampleRate = data.sampleRate === undefined ? 1 : data.sampleRate
    assertValidSampleRate(sampleRate)
    return { appId, profileAsOf, sampleRate }
  }
}
