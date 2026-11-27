import { Injectable } from '@nestjs/common'
import type { ClickHouseSettings } from '@clickhouse/client'
import {
  IUserPropertyAnalysisReq,
  IUserPropertyAnalysisRes,
  IUserPropertyAnalysisRow,
  IUserPropertyAnalysisValue,
  IUserPropertyListItem,
  MetaPropertyType,
  USER_PROPERTY_METRIC_ALIAS,
} from "@probe-x/shared-types/src"
import { BusinessException, ClickHouseService } from "@probe-x/shared-utils/src/lib/backend-common"
import { ISqlGenerateResult } from "@src/api/data-analysis/type"
import {
  generateUserPropertyAnalysisSql,
  generateUserPropertySummarySql,
} from './UserPropertyAnalysisSqlBuilder'

interface IUserPropertyMetadataQueryRow {
  property_name: string
  property_types: MetaPropertyType[]
}

const ANALYSIS_JSON_SETTINGS = {
  output_format_json_quote_64bit_integers: 1,
  output_format_json_quote_64bit_floats: 1,
} as ClickHouseSettings

@Injectable()
export class UserPropertyAnalysisService {
  constructor(private readonly clickhouseService: ClickHouseService) {
  }

  async getUserPropertyList(appId?: string): Promise<IUserPropertyListItem[]> {
    const where = appId ? 'WHERE app_id = {app_id:String}' : ''
    const params = appId ? { app_id: appId } : {}
    const rows = await this.clickhouseService.query<IUserPropertyMetadataQueryRow>(
      `SELECT property_name, groupUniqArray(property_type) AS property_types
       FROM \`probe_x\`.\`user_property_meta\`
       ${where}
       GROUP BY property_name`,
      params,
    )
    const validTypes = new Set<string>(Object.values(MetaPropertyType))
    const numericTypes = new Set<MetaPropertyType>([MetaPropertyType.NUMBER, MetaPropertyType.FLOAT])
    const properties = this.toArray(rows)
      .map(row => {
        const types = (row.property_types || []).filter(type => validTypes.has(type))
        if (!row.property_name || types.length === 0 || row.property_name === 'user_id') return null
        const typeFamilies = new Set(types.map(type => numericTypes.has(type) ? 'numeric' : type))
        return {
          propertyName: row.property_name,
          propertyType: types.includes(MetaPropertyType.FLOAT) ? MetaPropertyType.FLOAT : types[0],
          typeConflict: typeFamilies.size > 1,
        }
      })
      .filter(item => item !== null)
      .sort((left, right) => left.propertyName.localeCompare(right.propertyName))

    return [{
      propertyName: 'user_id',
      propertyType: MetaPropertyType.STRING,
      isBuiltin: true,
    }, ...properties]
  }

  async query(data: IUserPropertyAnalysisReq): Promise<IUserPropertyAnalysisRes> {
    const metadata = await this.getUserPropertyList(data.appId)
    const hasDimensions = Array.isArray(data.dimensions) && data.dimensions.length > 0
    const groupResult = hasDimensions
      ? this.buildSql(() => generateUserPropertyAnalysisSql(data, metadata))
      : null
    const summaryResult = this.buildSql(() => generateUserPropertySummarySql(data, metadata))

    const [groupRowsResult, summaryRowsResult] = await Promise.all([
      groupResult
        ? this.clickhouseService.query<IUserPropertyAnalysisRow>(groupResult.sql, groupResult.params, ANALYSIS_JSON_SETTINGS)
        : Promise.resolve([]),
      this.clickhouseService.query<IUserPropertyAnalysisRow>(summaryResult.sql, summaryResult.params, ANALYSIS_JSON_SETTINGS),
    ])
    const groupRows = this.toArray(groupRowsResult)
    const summaryRows = this.toArray(summaryRowsResult)

    return {
      rows: groupRows.slice(0, 1000).map(row => this.normalizeMetricRow(row)),
      summary: {
        [USER_PROPERTY_METRIC_ALIAS]: this.normalizeMetricValue(summaryRows[0]?.[USER_PROPERTY_METRIC_ALIAS]),
      },
      truncated: groupRows.length > 1000,
    }
  }

  private buildSql(generate: () => ISqlGenerateResult): ISqlGenerateResult {
    const result = generate()
    if (result.error) throw new BusinessException(result.error)
    if (!result.sql?.trim()) throw new BusinessException('生成的SQL语句为空')
    return result
  }

  private normalizeMetricRow(row: IUserPropertyAnalysisRow): IUserPropertyAnalysisRow {
    return Object.fromEntries(Object.entries(row).map(([key, value]) => [
      key,
      key === USER_PROPERTY_METRIC_ALIAS ? this.normalizeMetricValue(value) : value,
    ]))
  }

  private normalizeMetricValue(value: IUserPropertyAnalysisValue | undefined): string | null {
    return value === null || value === undefined ? null : String(value)
  }

  private toArray<T>(rows: T | T[] | null | undefined): T[] {
    if (!rows) return []
    return Array.isArray(rows) ? rows : [rows]
  }
}
