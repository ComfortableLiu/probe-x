import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Like, Repository } from 'typeorm'
import type { FindOptionsWhere } from 'typeorm'
import { v4 as uuidv4 } from 'uuid'
import { BusinessException } from '@probe-x/shared-utils/src/lib/backend-common'
import type {
  IPortraitQueryReq,
  IPortraitQueryRes,
  IPortraitReportDeleteReq,
  IPortraitReportDetail,
  IPortraitReportDetailReq,
  IPortraitReportItem,
  IPortraitReportListReq,
  IPortraitReportListRes,
  IPortraitReportRecalculateReq,
  IPortraitReportSaveReq,
  IPortraitReportUpdateReq,
  IUser,
} from '@probe-x/shared-types/src'
import { UserPortraitReportEntity } from '@probe-x/shared-utils/src/lib/backend-common'
import { AuthorizationService } from '../../../service/authorization.service'
import { UserPortraitService } from './user-portrait.service'
import {
  canEditOwnedResource,
  canViewOwnedResource,
  normalizePage,
  toArray,
  validateDescription,
  validateListScope,
  validateNameAndScope,
} from './access'

export const MAX_REPORT_JSON_SIZE = 10 * 1024 * 1024

function toIso(value: unknown, fallback?: unknown): string {
  const v = value ?? fallback
  if (v !== undefined && v !== null) {
    const d = new Date(v as string | Date)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  return new Date().toISOString()
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

@Injectable()
export class UserPortraitReportService {
  constructor(
    @InjectRepository(UserPortraitReportEntity) private readonly reportRepo: Repository<UserPortraitReportEntity>,
    private readonly authorizationService: AuthorizationService,
    private readonly portraitService: UserPortraitService,
  ) {}

  async list(data: IPortraitReportListReq, user: IUser): Promise<IPortraitReportListRes> {
    const req = data || {}
    const { page, pageSize } = normalizePage(req.page, req.pageSize, 100)
    const scopeFilter = validateListScope(req.scope)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    const kw = typeof req.keyword === 'string' ? req.keyword.trim() : ''
    const kwPatch = kw ? { name: Like(`%${kw}%`) } : {}
    const baseDeleted: FindOptionsWhere<UserPortraitReportEntity> = { isDeleted: false }

    let where: Array<FindOptionsWhere<UserPortraitReportEntity>>
    if (scopeFilter === 'PUBLIC') {
      where = [{ ...baseDeleted, scope: 'PUBLIC', ...kwPatch }]
    } else if (scopeFilter === 'PERSONAL') {
      where = [{ ...baseDeleted, scope: 'PERSONAL', creatorId: user?.userId || 0, ...kwPatch }]
    } else if (isAdmin) {
      where = [{ ...baseDeleted, ...kwPatch }]
    } else {
      where = [
        { ...baseDeleted, scope: 'PUBLIC', ...kwPatch },
        { ...baseDeleted, creatorId: user?.userId || 0, ...kwPatch },
      ]
    }

    const [items, total] = await this.reportRepo.findAndCount({
      where,
      order: { updateTime: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    })
    return {
      list: toArray(items).map(e => this.toItem(e)),
      total: Number(total),
      page,
      pageSize,
    }
  }

  async detail(data: IPortraitReportDetailReq, user: IUser): Promise<IPortraitReportDetail> {
    const entity = await this.findExisting(data?.reportId)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!canViewOwnedResource(entity, user, isAdmin)) {
      throw new BusinessException('无权限查看该报告')
    }
    return this.toDetail(entity)
  }

  async save(data: IPortraitReportSaveReq, user: IUser): Promise<IPortraitReportDetail> {
    const { name, scope } = validateNameAndScope(data?.name, data?.scope)
    this.assertRequestShape(data?.request)
    this.assertResultSize(data?.result)
    const description = validateDescription(data?.description)

    const localEntity: UserPortraitReportEntity = {
      reportId: uuidv4(),
      name,
      description: description === undefined ? null : description,
      requestJson: data.request as unknown as Record<string, unknown>,
      resultJson: data.result as unknown as Record<string, unknown>,
      crowdSnapshotJson: data.crowdSnapshot || null,
      scope,
      creatorId: user?.userId || 0,
      creatorName: user?.nickname || user?.username || '',
      isDeleted: false,
      dataAsOf: new Date(),
    }
    const saved = await this.reportRepo.save(localEntity)
    return this.toDetail({ ...localEntity, ...saved })
  }

  async update(data: IPortraitReportUpdateReq, user: IUser): Promise<IPortraitReportDetail> {
    const entity = await this.findExisting(data?.reportId)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!canEditOwnedResource(entity, user, isAdmin)) {
      throw new BusinessException('无权限修改该报告')
    }

    const patch: Partial<UserPortraitReportEntity> = {}
    if (data.name !== undefined || data.scope !== undefined) {
      const checked = validateNameAndScope(
        data.name !== undefined ? data.name : entity.name,
        data.scope !== undefined ? data.scope : entity.scope,
      )
      if (data.name !== undefined) patch.name = checked.name
      if (data.scope !== undefined) patch.scope = checked.scope
    }
    if (data.description !== undefined) {
      patch.description = validateDescription(data.description)
    }
    if (data.request !== undefined) {
      this.assertRequestShape(data.request)
      patch.requestJson = data.request as unknown as Record<string, unknown>
    }
    if (data.result !== undefined) {
      this.assertResultSize(data.result)
      patch.resultJson = data.result as unknown as Record<string, unknown>
      patch.dataAsOf = new Date()
    }
    if (data.crowdSnapshot !== undefined) {
      patch.crowdSnapshotJson = data.crowdSnapshot || null
    }

    if (Object.keys(patch).length > 0) {
      await this.reportRepo.update(entity.id as number, patch)
    }
    return this.detail({ reportId: data.reportId }, user)
  }

  async recalculate(data: IPortraitReportRecalculateReq, user: IUser): Promise<IPortraitQueryRes> {
    const entity = await this.findExisting(data?.reportId)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!canViewOwnedResource(entity, user, isAdmin)) {
      throw new BusinessException('无权限查看该报告')
    }
    return this.portraitService.query(entity.requestJson as unknown as IPortraitQueryReq, user)
  }

  async delete(data: IPortraitReportDeleteReq, user: IUser): Promise<{ success: true }> {
    const entity = await this.findExisting(data?.reportId)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!canEditOwnedResource(entity, user, isAdmin)) {
      throw new BusinessException('无权限删除该报告')
    }
    await this.reportRepo.update(entity.id as number, { isDeleted: true })
    return { success: true }
  }

  async getResultSnapshot(reportId: string): Promise<IPortraitQueryRes> {
    if (typeof reportId !== 'string' || !reportId.trim()) {
      throw new BusinessException('报告不存在或已删除')
    }
    const entity = await this.reportRepo.findOne({
      where: { reportId: reportId.trim(), isDeleted: false },
    })
    if (!entity) throw new BusinessException('报告不存在或已删除')
    return entity.resultJson as unknown as IPortraitQueryRes
  }

  private assertRequestShape(request: unknown): void {
    if (!isPlainObject(request)) {
      throw new BusinessException('报告 request 必须是非数组对象')
    }
  }

  private assertResultSize(result: unknown): void {
    if (!isPlainObject(result) || !Array.isArray(result.results) || !Array.isArray(result.crowdSummaries)) {
      throw new BusinessException('报告 result 结构不合法，必须包含 results 与 crowdSummaries 数组')
    }
    if (JSON.stringify(result).length > MAX_REPORT_JSON_SIZE) {
      throw new BusinessException('报告结果数据过大，请减少画像维度后重试')
    }
  }

  private toItem(entity: UserPortraitReportEntity): IPortraitReportItem {
    return {
      reportId: String(entity.reportId || ''),
      name: entity.name || '',
      description: entity.description ?? null,
      scope: entity.scope || 'PERSONAL',
      creatorId: Number(entity.creatorId || 0),
      creatorName: entity.creatorName || '',
      dataAsOf: entity.dataAsOf ? toIso(entity.dataAsOf) : toIso(entity.createTime),
      createTime: toIso(entity.createTime),
      updateTime: toIso(entity.updateTime, entity.createTime),
    }
  }

  private toDetail(entity: UserPortraitReportEntity): IPortraitReportDetail {
    return {
      ...this.toItem(entity),
      request: entity.requestJson as unknown as IPortraitQueryReq,
      result: entity.resultJson as unknown as IPortraitQueryRes,
      crowdSnapshot: entity.crowdSnapshotJson ?? undefined,
    }
  }

  private async findExisting(reportId: unknown): Promise<UserPortraitReportEntity> {
    if (typeof reportId !== 'string' || !reportId.trim()) {
      throw new BusinessException('报告不存在')
    }
    const entity = await this.reportRepo.findOne({
      where: { reportId: reportId.trim(), isDeleted: false },
    })
    if (!entity) throw new BusinessException('报告不存在')
    return entity
  }
}
