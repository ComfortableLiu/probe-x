import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Like, Repository } from 'typeorm'
import type { FindOptionsWhere } from 'typeorm'
import { v4 as uuidv4 } from 'uuid'
import { BusinessException } from '@probe-x/shared-utils/src/lib/backend-common'
import type {
  IPortraitAudienceRule,
  IPortraitSegmentCreateReq,
  IPortraitSegmentDeleteReq,
  IPortraitSegmentDetailReq,
  IPortraitSegmentItem,
  IPortraitSegmentListReq,
  IPortraitSegmentListRes,
  IPortraitSegmentRefreshReq,
  IPortraitSegmentUpdateReq,
  IUser,
} from '@probe-x/shared-types/src'
import {
  ClickHouseService,
  RedisService,
  UserPortraitSegmentEntity,
} from '@probe-x/shared-utils/src/lib/backend-common'
import { AuthorizationService } from '../../../service/authorization.service'
import { PortraitMetadataService } from './metadata.service'
import {
  canEditOwnedResource,
  canViewOwnedResource,
  normalizePage,
  PORTRAIT_CH_SETTINGS,
  toArray,
  toBusinessError,
  validateDescription,
  validateListScope,
  validateNameAndScope,
} from './access'
import {
  generateSegmentMemberInsertSql,
  validateAudienceRule,
} from './audience-rule-sql-builder'
import {
  getYesterdayDateStr,
  isValidDateOnly,
} from './portrait-sql-utils'
import type { IEventPropertyMeta } from './portrait-sql-utils'
import type { IUserPropertyListItem } from '@probe-x/shared-types/src'

const SEGMENT_LOCK_PREFIX = 'user-portrait-segment:lock:'

function toIsoString(value: unknown, fallback?: unknown): string {
  const primary = value !== undefined && value !== null ? value : fallback
  if (primary !== undefined && primary !== null && primary !== '') {
    const d = new Date(primary as string | number | Date)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  return new Date().toISOString()
}

function toCount(value: unknown): number {
  const n = Number(value || 0)
  return Number.isFinite(n) ? n : 0
}

function toDataEndDate(value: unknown): string | null {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10)
  return String(value).slice(0, 10)
}

export function toSegmentItem(entity: UserPortraitSegmentEntity): IPortraitSegmentItem {
  const dataEndDate = toDataEndDate(entity.dataEndDate)
  return {
    segmentId: String(entity.segmentId || ''),
    name: entity.name || '',
    description: entity.description ?? null,
    appId: entity.appId ?? null,
    rule: entity.ruleJson as unknown as IPortraitAudienceRule,
    scope: entity.scope || 'PERSONAL',
    status: entity.status || 'READY',
    totalUsers: toCount(entity.totalUsers),
    snapshotId: entity.snapshotId ?? null,
    dataEndDate,
    calculatedAt: entity.calculatedAt ? toIsoString(entity.calculatedAt) : null,
    lastError: entity.lastError ?? null,
    creatorId: Number(entity.creatorId || 0),
    creatorName: entity.creatorName || '',
    createTime: toIsoString(entity.createTime),
    updateTime: toIsoString(entity.updateTime, entity.createTime),
  }
}

@Injectable()
export class UserPortraitSegmentService {
  constructor(
    @InjectRepository(UserPortraitSegmentEntity) private readonly segmentRepo: Repository<UserPortraitSegmentEntity>,
    private readonly clickhouseService: ClickHouseService,
    private readonly redisService: RedisService,
    private readonly authorizationService: AuthorizationService,
    private readonly metadataService: PortraitMetadataService,
  ) {}

  async list(data: IPortraitSegmentListReq, user: IUser): Promise<IPortraitSegmentListRes> {
    const req = data || {}
    const { page, pageSize } = normalizePage(req.page, req.pageSize, 100)
    const scopeFilter = validateListScope(req.scope)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    const kw = typeof req.keyword === 'string' ? req.keyword.trim() : ''
    const kwPatch = kw ? { name: Like(`%${kw}%`) } : {}
    if (req.appId !== undefined && (typeof req.appId !== 'string' || !req.appId.trim())) {
      throw new BusinessException('appId 必须是非空字符串')
    }
    const appIdFilter = typeof req.appId === 'string' ? req.appId.trim() : undefined
    const appPatch = appIdFilter ? { appId: appIdFilter } : {}
    const baseDeleted: FindOptionsWhere<UserPortraitSegmentEntity> = { isDeleted: false }

    let where: Array<FindOptionsWhere<UserPortraitSegmentEntity>>
    if (scopeFilter === 'PUBLIC') {
      where = [{ ...baseDeleted, ...appPatch, scope: 'PUBLIC', ...kwPatch }]
    } else if (scopeFilter === 'PERSONAL') {
      where = [{ ...baseDeleted, ...appPatch, scope: 'PERSONAL', creatorId: user?.userId || 0, ...kwPatch }]
    } else if (isAdmin) {
      where = [{ ...baseDeleted, ...appPatch, ...kwPatch }]
    } else {
      where = [
        { ...baseDeleted, ...appPatch, scope: 'PUBLIC', ...kwPatch },
        { ...baseDeleted, ...appPatch, creatorId: user?.userId || 0, ...kwPatch },
      ]
    }

    const [items, total] = await this.segmentRepo.findAndCount({
      where,
      order: { updateTime: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    })
    return {
      list: toArray(items).map(toSegmentItem),
      total: Number(total),
      page,
      pageSize,
    }
  }

  async detail(data: IPortraitSegmentDetailReq, user: IUser): Promise<IPortraitSegmentItem> {
    const entity = await this.findExisting(data?.segmentId)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!canViewOwnedResource(entity, user, isAdmin)) {
      throw new BusinessException('无权限查看该分群')
    }
    return toSegmentItem(entity)
  }

  async create(data: IPortraitSegmentCreateReq, user: IUser): Promise<IPortraitSegmentItem> {
    const { name, scope } = validateNameAndScope(data?.name, data?.scope)
    const description = validateDescription(data?.description) ?? null
    const rule = data?.rule
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
      throw new BusinessException('人群规则不能为空')
    }

    const segmentId = uuidv4()
    const newSnapshotId = uuidv4()
    const [userMetaList, eventMetaList] = await Promise.all([
      this.metadataService.getUserMetaList(rule.appId),
      this.metadataService.getEventMetaList(),
    ])
    const preIns = generateSegmentMemberInsertSql({
      segmentId,
      snapshotId: 'precheck-snapshot',
      rule,
      maxEndDate: getYesterdayDateStr(),
      userProperties: userMetaList,
      eventProperties: eventMetaList,
    })
    if (preIns.error || !preIns.sql) throw new BusinessException(preIns.error || '生成成员 INSERT SQL 失败')

    const lockKey = SEGMENT_LOCK_PREFIX + segmentId
    let locked = false
    try {
      locked = await this.redisService.setNx(lockKey, newSnapshotId, 300)
    } catch (err) {
      throw toBusinessError(err)
    }
    if (!locked) throw new BusinessException('该分群正在计算中，请稍后再试')

    let savedEntityId: number | undefined
    try {
      const entity: UserPortraitSegmentEntity = {
        segmentId,
        name,
        description,
        appId: rule.appId || null,
        ruleJson: rule as unknown as Record<string, unknown>,
        scope,
        status: 'CALCULATING',
        totalUsers: 0,
        snapshotId: null,
        isDeleted: false,
        creatorId: user?.userId || 0,
        creatorName: user?.nickname || user?.username || '',
      }
      const saved = await this.segmentRepo.save(entity)
      savedEntityId = (saved?.id ?? entity.id) as number

      const ins = generateSegmentMemberInsertSql({
        segmentId,
        snapshotId: newSnapshotId,
        rule,
        userProperties: userMetaList,
        eventProperties: eventMetaList,
        maxEndDate: getYesterdayDateStr(),
      })
      if (ins.error || !ins.sql) throw new BusinessException(ins.error || '生成成员 INSERT SQL 失败')

      await this.clickhouseService.executeDDL(ins.sql, ins.params, { max_execution_time: 180 })
      const totalUsers = await this.countMembers(segmentId, newSnapshotId)
      const dataEndDate = getYesterdayDateStr()
      await this.segmentRepo.update(savedEntityId, {
        ruleJson: rule as unknown as Record<string, unknown>,
        status: 'READY',
        snapshotId: newSnapshotId,
        totalUsers,
        dataEndDate,
        calculatedAt: new Date(),
        lastError: null,
      })
    } catch (err) {
      const fresh = savedEntityId !== undefined
        ? await this.segmentRepo.findOne({ where: { id: savedEntityId } }).catch(() => null)
        : null
      if (!(fresh && fresh.snapshotId === newSnapshotId)) {
        const msg = toBusinessError(err).message
        try {
          if (savedEntityId !== undefined) {
            await this.segmentRepo.update(savedEntityId, { status: 'FAILED', lastError: msg })
          }
        } catch (uErr) {
          console.error('[user-portrait] 更新分群失败状态异常:', uErr)
        }
        await this.deleteSnapshotMembersBestEffort(segmentId, newSnapshotId)
        throw new BusinessException(msg)
      }
    } finally {
      await this.redisService.del(lockKey).catch(() => undefined)
    }
    return this.detail({ segmentId }, user)
  }

  async update(data: IPortraitSegmentUpdateReq, user: IUser): Promise<IPortraitSegmentItem> {
    const entity = await this.findExisting(data?.segmentId)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!canEditOwnedResource(entity, user, isAdmin)) {
      throw new BusinessException('无权限修改该分群')
    }

    const basePatch: Partial<UserPortraitSegmentEntity> = {}
    if (data.name !== undefined || data.scope !== undefined) {
      const checked = validateNameAndScope(
        data.name !== undefined ? data.name : entity.name,
        data.scope !== undefined ? data.scope : entity.scope,
      )
      if (data.name !== undefined) basePatch.name = checked.name
      if (data.scope !== undefined) basePatch.scope = checked.scope
    }
    if (data.description !== undefined) {
      basePatch.description = validateDescription(data.description)
    }

    const segmentId = String(entity.segmentId)
    const entityId = entity.id as number

    if (data.rule !== undefined) {
      const rule = data.rule
      try {
        validateAudienceRule(rule)
      } catch (err) {
        throw toBusinessError(err)
      }
      const [userMetaList, eventMetaList] = await Promise.all([
        this.metadataService.getUserMetaList(rule.appId || entity.appId || undefined),
        this.metadataService.getEventMetaList(),
      ])
      this.assertInsertSqlValid(segmentId, 'precheck-snapshot', rule, userMetaList, eventMetaList)

      const newSnapshotId = uuidv4()
      const lockKey = SEGMENT_LOCK_PREFIX + segmentId
      let locked = false
      try {
        locked = await this.redisService.setNx(lockKey, newSnapshotId, 300)
      } catch (err) {
        throw toBusinessError(err)
      }
      if (!locked) throw new BusinessException('该分群正在计算中，请稍后再试')

      const oldSnapshotId = entity.snapshotId || null
      try {
        await this.segmentRepo.update(entityId, { status: 'CALCULATING' })
        this.assertInsertSqlValid(segmentId, newSnapshotId, rule, userMetaList, eventMetaList)
        const ins = generateSegmentMemberInsertSql({
          segmentId,
          snapshotId: newSnapshotId,
          rule,
          userProperties: userMetaList,
          eventProperties: eventMetaList,
          maxEndDate: getYesterdayDateStr(),
        })
        if (ins.error || !ins.sql) throw new BusinessException(ins.error || '生成成员 INSERT SQL 失败')
        await this.clickhouseService.executeDDL(ins.sql, ins.params, { max_execution_time: 180 })
        const totalUsers = await this.countMembers(segmentId, newSnapshotId)
        const dataEndDate = getYesterdayDateStr()

        await this.segmentRepo.update(entityId, {
          ...basePatch,
          ruleJson: rule as unknown as Record<string, unknown>,
          appId: rule.appId || null,
          snapshotId: newSnapshotId,
          totalUsers,
          status: 'READY',
          dataEndDate,
          calculatedAt: new Date(),
          lastError: null,
        })

        if (oldSnapshotId && oldSnapshotId !== newSnapshotId) {
          await this.clickhouseService.executeDDL(
            'ALTER TABLE probe_x.user_portrait_segment_members DELETE WHERE segment_id = {seg:String} AND snapshot_id = {oldSnap:String}',
            { seg: segmentId, oldSnap: oldSnapshotId },
          ).catch(() => undefined)
        }
      } catch (err) {
        const fresh = await this.segmentRepo.findOne({ where: { id: entityId } }).catch(() => null)
        if (!(fresh && fresh.snapshotId === newSnapshotId)) {
          const msg = toBusinessError(err).message
          try {
            await this.segmentRepo.update(entityId, {
              status: 'FAILED',
              lastError: msg,
            })
          } catch (uErr) {
            console.error('[user-portrait] 更新分群失败状态异常:', uErr)
          }
          await this.deleteSnapshotMembersBestEffort(segmentId, newSnapshotId)
          throw new BusinessException(msg)
        }
      } finally {
        await this.redisService.del(lockKey).catch(() => undefined)
      }
      return this.detail({ segmentId }, user)
    }

    if (Object.keys(basePatch).length > 0) {
      await this.segmentRepo.update(entityId, basePatch)
    }
    return this.detail({ segmentId }, user)
  }

  async refresh(data: IPortraitSegmentRefreshReq, user: IUser): Promise<IPortraitSegmentItem> {
    const entity = await this.findExisting(data?.segmentId)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!canEditOwnedResource(entity, user, isAdmin)) {
      throw new BusinessException('无权限修改该分群')
    }
    if (data.profileAsOf !== undefined && !isValidDateOnly(data.profileAsOf)) {
      throw new BusinessException('profileAsOf 必须是合法的 YYYY-MM-DD 日期')
    }

    const segmentId = String(entity.segmentId)
    const entityId = entity.id as number
    const rule = entity.ruleJson as unknown as IPortraitAudienceRule
    const effectiveRule: IPortraitAudienceRule = data.profileAsOf !== undefined
      ? { ...rule, profileAsOf: data.profileAsOf }
      : rule
    const [userMetaList, eventMetaList] = await Promise.all([
      this.metadataService.getUserMetaList(rule?.appId || entity.appId || undefined),
      this.metadataService.getEventMetaList(),
    ])
    const preIns = generateSegmentMemberInsertSql({
      segmentId,
      snapshotId: 'precheck-snapshot',
      rule: effectiveRule,
      userProperties: userMetaList,
      eventProperties: eventMetaList,
      maxEndDate: getYesterdayDateStr(),
    })
    if (preIns.error || !preIns.sql) throw new BusinessException(preIns.error || '生成成员 INSERT SQL 失败')

    const newSnapshotId = uuidv4()
    const lockKey = SEGMENT_LOCK_PREFIX + segmentId
    let locked = false
    try {
      locked = await this.redisService.setNx(lockKey, newSnapshotId, 300)
    } catch (err) {
      throw toBusinessError(err)
    }
    if (!locked) throw new BusinessException('该分群正在计算中，请稍后再试')

    const oldSnapshotId = entity.snapshotId || null
    try {
      await this.segmentRepo.update(entityId, { status: 'CALCULATING' })
      const ins = generateSegmentMemberInsertSql({
        segmentId,
        snapshotId: newSnapshotId,
        rule: effectiveRule,
        userProperties: userMetaList,
        eventProperties: eventMetaList,
        maxEndDate: getYesterdayDateStr(),
      })
      if (ins.error || !ins.sql) throw new BusinessException(ins.error || '生成成员 INSERT SQL 失败')

      await this.clickhouseService.executeDDL(ins.sql, ins.params, { max_execution_time: 180 })
      const totalUsers = await this.countMembers(segmentId, newSnapshotId)
      const dataEndDate = getYesterdayDateStr()
      await this.segmentRepo.update(entityId, {
        ruleJson: effectiveRule as unknown as Record<string, unknown>,
        snapshotId: newSnapshotId,
        totalUsers,
        dataEndDate,
        calculatedAt: new Date(),
        status: 'READY',
        lastError: null,
      })

      if (oldSnapshotId && oldSnapshotId !== newSnapshotId) {
        await this.deleteSnapshotMembersBestEffort(segmentId, oldSnapshotId)
      }
    } catch (err) {
      const fresh = await this.segmentRepo.findOne({ where: { id: entityId } }).catch(() => null)
      if (!(fresh && fresh.snapshotId === newSnapshotId)) {
        const msg = toBusinessError(err).message
        try {
          await this.segmentRepo.update(entityId, {
            status: 'FAILED',
            lastError: msg,
          })
        } catch (uErr) {
          console.error('[user-portrait] 更新分群失败状态异常:', uErr)
        }
        await this.deleteSnapshotMembersBestEffort(segmentId, newSnapshotId)
        throw new BusinessException(msg)
      }
    } finally {
      await this.redisService.del(lockKey).catch(() => undefined)
    }
    return this.detail({ segmentId }, user)
  }

  async delete(data: IPortraitSegmentDeleteReq, user: IUser): Promise<{ success: true }> {
    const entity = await this.findExisting(data?.segmentId)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!canEditOwnedResource(entity, user, isAdmin)) {
      throw new BusinessException('无权限删除该分群')
    }
    await this.segmentRepo.update(entity.id as number, { isDeleted: true })
    await this.clickhouseService.executeDDL(
      'ALTER TABLE probe_x.user_portrait_segment_members DELETE WHERE segment_id = {seg:String}',
      { seg: String(entity.segmentId) },
    ).catch(() => undefined)
    return { success: true }
  }

  private async findExisting(segmentId: unknown): Promise<UserPortraitSegmentEntity> {
    if (typeof segmentId !== 'string' || !segmentId.trim()) {
      throw new BusinessException('分群不存在')
    }
    const entity = await this.segmentRepo.findOne({
      where: { segmentId: segmentId.trim(), isDeleted: false },
    })
    if (!entity) throw new BusinessException('分群不存在')
    return entity
  }

  private assertInsertSqlValid(
    segmentId: string,
    snapshotId: string,
    rule: IPortraitAudienceRule,
    userProperties: IUserPropertyListItem[],
    eventProperties: IEventPropertyMeta[],
  ): void {
    const res = generateSegmentMemberInsertSql({
      segmentId,
      snapshotId,
      rule,
      userProperties,
      eventProperties,
      maxEndDate: getYesterdayDateStr(),
    })
    if (res.error || !res.sql) throw new BusinessException(res.error || '生成成员 INSERT SQL 失败')
  }

  private async countMembers(segmentId: string, snapshotId: string): Promise<number> {
    const rows = toArray(await this.clickhouseService.query<{ cnt?: unknown }>(
      'SELECT count() AS cnt FROM probe_x.user_portrait_segment_members WHERE segment_id = {segId:String} AND snapshot_id = {snapId:String}',
      { segId: segmentId, snapId: snapshotId },
      PORTRAIT_CH_SETTINGS,
    ))
    return toCount(rows[0]?.cnt)
  }

  private async deleteSnapshotMembersBestEffort(segmentId: string, snapshotId: string): Promise<void> {
    await this.clickhouseService.executeDDL(
      'ALTER TABLE probe_x.user_portrait_segment_members DELETE WHERE segment_id = {seg:String} AND snapshot_id = {snap:String}',
      { seg: segmentId, snap: snapshotId },
    ).catch(() => undefined)
  }
}
