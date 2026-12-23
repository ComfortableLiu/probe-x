import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { MetaPropertyStatus } from '@probe-x/shared-types/src'
import type { MetaPropertyType, IUserPropertyListItem } from '@probe-x/shared-types/src'
import {
  ClickHouseService,
  MetaPropertyEntity,
} from '@probe-x/shared-utils/src/lib/backend-common'
import { UserPropertyAnalysisService } from '../user-property-analysis.service'
import type { IEventPropertyMeta } from './portrait-sql-utils'
import { errorMessage, toArray } from './access'

const EVENT_COLUMNS_CACHE_TTL_MS = 5 * 60 * 1000

@Injectable()
export class PortraitMetadataService {
  private columnsCache: { expiresAt: number; columns: Set<string> } | null = null

  constructor(
    private readonly clickhouseService: ClickHouseService,
    private readonly userPropertyAnalysisService: UserPropertyAnalysisService,
    @InjectRepository(MetaPropertyEntity) private readonly metaPropertyRepo: Repository<MetaPropertyEntity>,
  ) {}

  async getUserMetaList(appId?: string): Promise<IUserPropertyListItem[]> {
    return this.userPropertyAnalysisService.getUserPropertyList(appId)
  }

  async getEventMetaList(): Promise<IEventPropertyMeta[]> {
    const rows = toArray(await this.metaPropertyRepo.find({ where: { status: MetaPropertyStatus.VALID } }))
    const validRows = rows.filter(r => r && typeof r.propertyName === 'string' && r.propertyName && Boolean(r.propertyType))

    const cached = this.columnsCache
    if (cached && cached.expiresAt > Date.now()) {
      return this.filterByColumns(validRows, cached.columns)
    }

    try {
      const res = await this.clickhouseService.query<{ name: string }>(
        'SELECT name FROM system.columns WHERE database = {db:String} AND table = {tbl:String}',
        { db: 'probe_x', tbl: 'final_event_log' },
      )
      const chRows = toArray(res)
      const columns = new Set(
        chRows
          .map(r => (r && r.name !== undefined && r.name !== null ? String(r.name) : ''))
          .filter(name => name.length > 0),
      )
      if (chRows.length > 0 && columns.size > 0) {
        this.columnsCache = { expiresAt: Date.now() + EVENT_COLUMNS_CACHE_TTL_MS, columns }
        return this.filterByColumns(validRows, columns)
      }
      console.warn('[portrait-metadata] system.columns 返回空，本次降级返回 MySQL meta_property 有效事件属性')
    } catch (err) {
      console.warn('[portrait-metadata] 查询 system.columns 失败，本次降级返回 MySQL meta_property 有效事件属性:', errorMessage(err))
    }

    return validRows.map(r => ({
      propertyName: String(r.propertyName),
      propertyType: r.propertyType as MetaPropertyType,
    }))
  }

  private filterByColumns(rows: MetaPropertyEntity[], columns: Set<string>): IEventPropertyMeta[] {
    return rows
      .filter(r => columns.has(String(r.propertyName)))
      .map(r => ({
        propertyName: String(r.propertyName),
        propertyType: r.propertyType as MetaPropertyType,
      }))
  }
}
