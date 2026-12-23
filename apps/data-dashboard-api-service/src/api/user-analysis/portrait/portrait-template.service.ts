import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Like, Repository } from 'typeorm'
import type { FindOptionsWhere } from 'typeorm'
import { v4 as uuidv4 } from 'uuid'
import { BusinessException } from '@probe-x/shared-utils/src/lib/backend-common'
import type {
  IPortraitTemplateConfig,
  IPortraitTemplateCreateReq,
  IPortraitTemplateDeleteReq,
  IPortraitTemplateDetail,
  IPortraitTemplateDetailReq,
  IPortraitTemplateItem,
  IPortraitTemplateListReq,
  IPortraitTemplateListRes,
  IPortraitTemplateUpdateReq,
  IUser,
} from '@probe-x/shared-types/src'
import {
  UserPortraitTemplateEntity,
} from '@probe-x/shared-utils/src/lib/backend-common'
import { AuthorizationService } from '../../../service/authorization.service'
import {
  canEditOwnedResource,
  canViewOwnedResource,
  normalizePage,
  toArray,
  validateDescription,
  validateListScope,
  validateNameAndScope,
} from './access'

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
export class UserPortraitTemplateService {
  constructor(
    @InjectRepository(UserPortraitTemplateEntity) private readonly templateRepo: Repository<UserPortraitTemplateEntity>,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async list(data: IPortraitTemplateListReq, user: IUser): Promise<IPortraitTemplateListRes> {
    const req = data || {}
    const { page, pageSize } = normalizePage(req.page, req.pageSize, 100)
    const scopeFilter = validateListScope(req.scope)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    const kw = typeof req.keyword === 'string' ? req.keyword.trim() : ''
    const kwPatch = kw ? { name: Like(`%${kw}%`) } : {}
    const baseDeleted: FindOptionsWhere<UserPortraitTemplateEntity> = { isDeleted: false }

    let where: Array<FindOptionsWhere<UserPortraitTemplateEntity>>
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

    const [items, total] = await this.templateRepo.findAndCount({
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

  async detail(data: IPortraitTemplateDetailReq, user: IUser): Promise<IPortraitTemplateDetail> {
    const entity = await this.findExisting(data?.templateId)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!canViewOwnedResource(entity, user, isAdmin)) {
      throw new BusinessException('无权限查看该画像模版')
    }
    return this.toDetail(entity)
  }

  async create(data: IPortraitTemplateCreateReq, user: IUser): Promise<IPortraitTemplateDetail> {
    const { name, scope } = validateNameAndScope(data?.name, data?.scope)
    this.validateConfig(data?.config)
    const description = validateDescription(data?.description)

    const localEntity: UserPortraitTemplateEntity = {
      templateId: uuidv4(),
      name,
      description: description ?? null,
      configJson: data.config as unknown as Record<string, unknown>,
      scope,
      creatorId: user?.userId || 0,
      creatorName: user?.nickname || user?.username || '',
      isDeleted: false,
    }
    const saved = await this.templateRepo.save(localEntity)
    return this.toDetail(Object.assign(localEntity, saved))
  }

  async update(data: IPortraitTemplateUpdateReq, user: IUser): Promise<IPortraitTemplateDetail> {
    const entity = await this.findExisting(data?.templateId)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!canEditOwnedResource(entity, user, isAdmin)) {
      throw new BusinessException('无权限修改该画像模版')
    }

    const patch: Partial<UserPortraitTemplateEntity> = {}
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
    if (data.config !== undefined) {
      this.validateConfig(data.config)
      patch.configJson = data.config as unknown as Record<string, unknown>
    }

    if (Object.keys(patch).length > 0) {
      await this.templateRepo.update(entity.id as number, patch)
    }
    return this.detail({ templateId: data.templateId }, user)
  }

  async delete(data: IPortraitTemplateDeleteReq, user: IUser): Promise<{ success: true }> {
    const entity = await this.findExisting(data?.templateId)
    const isAdmin = await this.authorizationService.isAdmin(user?.userId || 0)
    if (!canEditOwnedResource(entity, user, isAdmin)) {
      throw new BusinessException('无权限删除该画像模版')
    }
    await this.templateRepo.update(entity.id as number, { isDeleted: true })
    return { success: true }
  }

  private toItem(entity: UserPortraitTemplateEntity): IPortraitTemplateItem {
    return {
      templateId: String(entity.templateId || ''),
      name: entity.name || '',
      description: entity.description ?? null,
      scope: entity.scope || 'PERSONAL',
      creatorId: Number(entity.creatorId || 0),
      creatorName: entity.creatorName || '',
      createTime: toIso(entity.createTime),
      updateTime: toIso(entity.updateTime, entity.createTime),
    }
  }

  private toDetail(entity: UserPortraitTemplateEntity): IPortraitTemplateDetail {
    return {
      ...this.toItem(entity),
      config: entity.configJson as unknown as IPortraitTemplateConfig,
    }
  }

  private validateConfig(config: unknown): void {
    if (!isPlainObject(config)) throw new BusinessException('画像模版配置必须是对象')
    if (!Array.isArray(config.dimensions) || config.dimensions.length > 19) {
      throw new BusinessException('画像模版 dimensions 必须是长度不超过19的数组')
    }
    if (config.sampleRate !== undefined) {
      if (typeof config.sampleRate !== 'number' || !Number.isFinite(config.sampleRate) || config.sampleRate <= 0 || config.sampleRate > 1) {
        throw new BusinessException('画像模版 sampleRate 必须是 (0, 1] 之间的数字')
      }
    }
    if (config.enableTgi !== undefined && typeof config.enableTgi !== 'boolean') {
      throw new BusinessException('画像模版 enableTgi 必须是布尔值')
    }
    for (const d of config.dimensions as unknown[]) {
      if (!isPlainObject(d) || typeof d.id !== 'string' || !d.id.trim()) {
        throw new BusinessException('画像模版维度必须包含非空 id')
      }
      if (d.kind !== 'PROPERTY' && d.kind !== 'CROSS' && d.kind !== 'BEHAVIOR') {
        throw new BusinessException(`画像模版维度 kind 不合法：${String(d.kind ?? '')}`)
      }
    }
  }

  private async findExisting(templateId: unknown): Promise<UserPortraitTemplateEntity> {
    if (typeof templateId !== 'string' || !templateId.trim()) {
      throw new BusinessException('画像模版不存在')
    }
    const entity = await this.templateRepo.findOne({
      where: { templateId: templateId.trim(), isDeleted: false },
    })
    if (!entity) throw new BusinessException('画像模版不存在')
    return entity
  }
}
