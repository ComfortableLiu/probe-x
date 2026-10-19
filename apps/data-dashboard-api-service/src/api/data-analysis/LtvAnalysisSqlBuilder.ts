import {
  IAttributionAnalysisFilter,
  ILtvAnalysisReq,
  MetaPropertyType,
} from "@probe-x/shared-types/src"
import { ISqlGenerateResult, META_TYPE_TO_CH_TYPE } from "@src/api/data-analysis/type"

/**
 * 生成参数键（使用局部索引避免并发冲突）
 */
function generateParamKey(prefix: string, indexRef: { value: number }): string {
  indexRef.value += 1
  return `param_${prefix}_${indexRef.value}`
}

/**
 * 重置参数索引
 */
function resetParamIndex(indexRef: { value: number }) {
  indexRef.value = 0
}

/**
 * 强制用反引号包裹字段名
 */
function wrapFieldWithBacktick(field: string): string {
  return `\`${field.replace(/`/g, '``')}\``
}

/**
 * 清理参数名中的特殊字符
 */
function sanitizeParamName(name: string): string {
  return name.replace(/[\$\-\.\s]/g, '_')
}

/**
 * 构建过滤条件子句（带参数占位符）
 */
function buildFilterClause(filters: IAttributionAnalysisFilter[], params: Record<string, any>, indexRef: { value: number }): string {
  if (filters.length === 0) return ''

  const filterClauses = filters.map(filter => {
    const { propertyName, propertyType, compareType, propertyValue } = filter
    const field = wrapFieldWithBacktick(propertyName)
    const chType = META_TYPE_TO_CH_TYPE[propertyType]

    switch (compareType) {
      case 'EQUAL':
        return buildEqualFilter(field, propertyName, propertyValue, propertyType, chType, params, indexRef)
      case 'NOT_EQUAL':
        return buildNotEqualFilter(field, propertyName, propertyValue, propertyType, chType, params, indexRef)
      case 'GREATER_THAN':
        return buildSingleValueFilter(field, propertyName, propertyValue, propertyType, chType, params, '>', indexRef)
      case 'GREATER_THAN_OR_EQUAL':
        return buildSingleValueFilter(field, propertyName, propertyValue, propertyType, chType, params, '>=', indexRef)
      case 'LESS_THAN':
        return buildSingleValueFilter(field, propertyName, propertyValue, propertyType, chType, params, '<', indexRef)
      case 'LESS_THAN_OR_EQUAL':
        return buildSingleValueFilter(field, propertyName, propertyValue, propertyType, chType, params, '<=', indexRef)
      case 'RANGE':
        return buildRangeFilter(field, propertyName, propertyValue as number[] | string[], propertyType, chType, params, indexRef)
      case 'CONTAINS':
        return buildContainsFilter(field, propertyName, propertyValue as string[] | string, params, indexRef)
      case 'NOT_CONTAINS':
        return buildNotContainsFilter(field, propertyName, propertyValue as string[] | string, params, indexRef)
      case 'REGEX':
        return buildRegexFilter(field, propertyName, propertyValue as string, params, indexRef)
      default:
        throw new Error(`不支持的比较类型：${compareType}`)
    }
  })

  return filterClauses.filter(Boolean).join(' AND ')
}

function buildEqualFilter(
  field: string,
  propertyName: string,
  value: any,
  propertyType: MetaPropertyType,
  chType: string,
  params: Record<string, any>,
  indexRef: { value: number },
): string {
  if (Array.isArray(value)) {
    const paramKeys = value.map((item, idx) => {
      const paramKey = generateParamKey(`${propertyType}_${sanitizeParamName(propertyName)}_equal_${idx}`, indexRef)
      params[paramKey] = item
      return `{${paramKey}:${chType}}`
    })
    return `${field} IN (${paramKeys.join(', ')})`
  }

  const paramKey = generateParamKey(`${propertyType}_${sanitizeParamName(propertyName)}_equal`, indexRef)
  params[paramKey] = value
  return `${field} = {${paramKey}:${chType}}`
}

function buildNotEqualFilter(
  field: string,
  propertyName: string,
  value: any,
  propertyType: MetaPropertyType,
  chType: string,
  params: Record<string, any>,
  indexRef: { value: number },
): string {
  if (Array.isArray(value)) {
    const paramKeys = value.map((item, idx) => {
      const paramKey = generateParamKey(`${propertyType}_${sanitizeParamName(propertyName)}_not_equal_${idx}`, indexRef)
      params[paramKey] = item
      return `{${paramKey}:${chType}}`
    })
    return `${field} NOT IN (${paramKeys.join(', ')})`
  }

  const paramKey = generateParamKey(`${propertyType}_${sanitizeParamName(propertyName)}_not_equal`, indexRef)
  params[paramKey] = value
  return `${field} != {${paramKey}:${chType}}`
}

function buildSingleValueFilter(
  field: string,
  propertyName: string,
  value: any,
  propertyType: MetaPropertyType,
  chType: string,
  params: Record<string, any>,
  operator: string,
  indexRef: { value: number },
): string {
  const operatorKey = operator.replace(/=/g, 'eq').replace(/>/g, 'gt').replace(/</g, 'lt')
  const paramKey = generateParamKey(`${propertyType}_${sanitizeParamName(propertyName)}_${operatorKey}`, indexRef)
  params[paramKey] = value
  return `${field} ${operator} {${paramKey}:${chType}}`
}

function buildRangeFilter(
  field: string,
  propertyName: string,
  value: number[] | string[],
  propertyType: MetaPropertyType,
  chType: string,
  params: Record<string, any>,
  indexRef: { value: number },
): string {
  if (value.length !== 2) {
    throw new Error('区间过滤条件必须包含两个值')
  }
  const [min, max] = value

  const minParamKey = generateParamKey(`${propertyType}_${sanitizeParamName(propertyName)}_range_min`, indexRef)
  const maxParamKey = generateParamKey(`${propertyType}_${sanitizeParamName(propertyName)}_range_max`, indexRef)

  params[minParamKey] = min
  params[maxParamKey] = max

  return `${field} BETWEEN {${minParamKey}:${chType}} AND {${maxParamKey}:${chType}}`
}

function buildContainsFilter(
  field: string,
  propertyName: string,
  value: string[] | string,
  params: Record<string, any>,
  indexRef: { value: number },
): string {
  const values = Array.isArray(value) ? value : [value]
  const containsClauses = values.map((item, idx) => {
    const paramKey = generateParamKey(`string_${sanitizeParamName(propertyName)}_contains_${idx}`, indexRef)
    params[paramKey] = item
    return `position(${field}, {${paramKey}:String}) > 0`
  })
  return `(${containsClauses.join(' OR ')})`
}

function buildNotContainsFilter(
  field: string,
  propertyName: string,
  value: string[] | string,
  params: Record<string, any>,
  indexRef: { value: number },
): string {
  const values = Array.isArray(value) ? value : [value]
  const notContainsClauses = values.map((item, idx) => {
    const paramKey = generateParamKey(`string_${sanitizeParamName(propertyName)}_not_contains_${idx}`, indexRef)
    params[paramKey] = item
    return `position(${field}, {${paramKey}:String}) = 0`
  })
  return notContainsClauses.join(' AND ')
}

function buildRegexFilter(
  field: string,
  propertyName: string,
  value: string,
  params: Record<string, any>,
  indexRef: { value: number },
): string {
  const paramKey = generateParamKey(`string_${sanitizeParamName(propertyName)}_regex`, indexRef)
  params[paramKey] = value
  return `${field} REGEXP {${paramKey}:String}`
}

/** 单个营收事件在 SQL 中的指标标识（event_0/event_1/...），total 为各事件合并口径 */
export const LTV_TOTAL_METRIC_KEY = 'total'

/**
 * 生成 LTV 分析 SQL
 * 口径（与神策 LTV 模型一致）：
 * 1. 初始队列：同一用户多次触发初始事件只计入最早那天（toDate(MIN($log_time))），每用户仅属一个队列
 * 2. 首日顺序敏感：仅不早于首次初始事件时间戳的营收事件才计入
 * 3. 窗口 w 指 [初始日期, 初始日期 + w 天]，0 表示当日；仅按天粒度
 * 4. 每个营收事件输出 event_i 与 total 两路明细，total 为各事件合并口径（金额求和、人数跨事件去重）
 *
 * SQL 只输出原始聚合列（累计营收/累计营收人数/日营收/日营收人数/日新增营收人数），
 * ARPU、ARPPU 由 service 层相除得到，避免在 SQL 中重复书写长表达式。
 *
 * @param params LTV 分析请求参数
 * @returns SQL生成结果
 */
export function generateLtvAnalysisSql(params: ILtvAnalysisReq): ISqlGenerateResult {
  const indexRef = { value: 0 }
  resetParamIndex(indexRef)
  const sqlParams: Record<string, any> = {}

  try {
    // 基础参数校验
    if (!params.initialEvent?.eventName) {
      return { sql: '', params: {}, error: '初始事件名称不能为空' }
    }
    if (!params.revenueEvents || params.revenueEvents.length === 0) {
      return { sql: '', params: {}, error: '营收事件不能为空' }
    }
    if (params.revenueEvents.some(item => !item.eventName)) {
      return { sql: '', params: {}, error: '营收事件名称不能为空' }
    }
    if (params.revenueEvents.some(item => !item.valueProperty)) {
      return { sql: '', params: {}, error: '营收事件的金额属性不能为空' }
    }
    if (!params.timeRange || params.timeRange.length !== 2) {
      return { sql: '', params: {}, error: '时间范围格式错误' }
    }
    if (!params.ltvWindows || params.ltvWindows.length === 0) {
      return { sql: '', params: {}, error: 'LTV 窗口不能为空' }
    }
    // 窗口去重排序，0 表示当日，限定为 0-365 的整数
    const windows = [...new Set(params.ltvWindows.filter(day => Number.isInteger(day) && day >= 0 && day <= 365))]
      .sort((a, b) => a - b)
    if (windows.length === 0) {
      return { sql: '', params: {}, error: 'LTV 窗口必须为 0-365 的整数' }
    }

    const [startDate, endDate] = params.timeRange
    const { dimension = [], globalFilters = [] } = params

    // 时间范围过滤（与漏斗/留存分析一致，使用客户端日志时间 $log_time）
    const startParamKey = generateParamKey('time_start', indexRef)
    const endParamKey = generateParamKey('time_end', indexRef)
    sqlParams[startParamKey] = `${startDate} 00:00:00.000`
    sqlParams[endParamKey] = `${endDate} 23:59:59.999`
    const timeFilter = `${wrapFieldWithBacktick('$log_time')} BETWEEN toDateTime64({${startParamKey}:String}, 3) AND toDateTime64({${endParamKey}:String}, 3)`

    // 全局过滤条件
    const globalWhereClause = buildFilterClause(globalFilters, sqlParams, indexRef)

    // 维度字段处理（单分组：取用户首次初始事件的属性值，营收侧不做属性关联）
    const dimensionFields = [...new Set(dimension)]
      .filter(field => field && typeof field === 'string' && field.trim() !== '')
      .map(field => wrapFieldWithBacktick(field))

    // 初始事件条件
    const initialEventNameParamKey = generateParamKey('initial_event_name', indexRef)
    sqlParams[initialEventNameParamKey] = params.initialEvent.eventName
    let initialEventCondition = `${wrapFieldWithBacktick('$event_name')} = {${initialEventNameParamKey}:String}`
    if (params.initialEvent.filters && params.initialEvent.filters.length > 0) {
      const initialFilterClause = buildFilterClause(params.initialEvent.filters, sqlParams, indexRef)
      if (initialFilterClause) {
        initialEventCondition = `${initialEventCondition} AND ${initialFilterClause}`
      }
    }

    // 实体口径：登录用户按 $uid；匿名用户（$uid 为 0 或 -1 的 UInt64 回绕值）回退到 $device_id
    const entityIdExpr = `if(${wrapFieldWithBacktick('$uid')} = 0 OR ${wrapFieldWithBacktick('$uid')} = 18446744073709551615, concat('d_', ${wrapFieldWithBacktick('$device_id')}), concat('u_', toString(${wrapFieldWithBacktick('$uid')})))`

    // 营收事件时间范围向后扩展最大窗口天数
    const maxWindow = Math.max(...windows)
    const extendedEndParamKey = generateParamKey('extended_end', indexRef)
    sqlParams[extendedEndParamKey] = `${endDate} 23:59:59.999`
    const revenueTimeFilter = `${wrapFieldWithBacktick('$log_time')} BETWEEN toDateTime64({${startParamKey}:String}, 3) AND date_add(DAY, ${maxWindow}, toDateTime64({${extendedEndParamKey}:String}, 3))`

    // 生成窗口参数（0 表示当日，列名统一使用 _{w}d 后缀）
    const windowParamKeys = windows.map(day => {
      const paramKey = generateParamKey(`window_${day}d`, indexRef)
      sqlParams[paramKey] = day
      return { day, paramKey }
    })

    // 每个营收事件生成 event_i 与 total 两路明细（total 为各事件合并口径）
    const tableName = '`probe_x`.`final_event_log`'
    const metricKeys: string[] = []
    const revenueRawSelects: string[] = []
    params.revenueEvents.forEach((event, index) => {
      const metricKey = `event_${index}`
      metricKeys.push(metricKey)

      const eventNameParamKey = generateParamKey(`revenue_event_name_${index}`, indexRef)
      sqlParams[eventNameParamKey] = event.eventName
      let eventCondition = `${wrapFieldWithBacktick('$event_name')} = {${eventNameParamKey}:String}`
      if (event.filters && event.filters.length > 0) {
        const filterClause = buildFilterClause(event.filters, sqlParams, indexRef)
        if (filterClause) {
          eventCondition = `${eventCondition} AND ${filterClause}`
        }
      }

      // 营收系数（利润比例）默认 1，金额 = 金额属性 × 系数
      const coefficient = typeof event.coefficient === 'number' && Number.isFinite(event.coefficient) && event.coefficient > 0
        ? event.coefficient
        : 1
      const coefficientParamKey = generateParamKey(`coefficient_${index}`, indexRef)
      sqlParams[coefficientParamKey] = coefficient
      // 金额属性可能是数值列或字符串列：统一 toString 后用 toFloat64OrZero 兼容并兜底非法值为 0
      const revenueExpr = `toFloat64OrZero(toString(${wrapFieldWithBacktick(event.valueProperty)})) * {${coefficientParamKey}:Float64}`

      const buildSelect = (key: string) => `  SELECT
    '${key}' AS metric_key,
    ${entityIdExpr} AS entity_id,
    ${wrapFieldWithBacktick('$log_time')} AS revenue_time,
    ${revenueExpr} AS revenue
  FROM ${tableName}
  WHERE ${revenueTimeFilter}
    AND ${eventCondition}
    ${globalWhereClause ? `AND ${globalWhereClause}` : ''}`
      revenueRawSelects.push(buildSelect(metricKey), buildSelect(LTV_TOTAL_METRIC_KEY))
    })
    metricKeys.push(LTV_TOTAL_METRIC_KEY)

    // 构建维度字段的 SELECT 和 GROUP BY
    const cohortDimensionSelect = dimensionFields.length > 0
      ? dimensionFields.map(f => `argMin(${f}, ${wrapFieldWithBacktick('$log_time')}) AS ${f}`).join(',\n    ')
      : ''
    const dimensionSelect = dimensionFields.length > 0
      ? dimensionFields.join(', ')
      : ''
    const dimensionGroupBy = dimensionFields.length > 0
      ? `GROUP BY cohort_date, ${dimensionFields.join(', ')}`
      : 'GROUP BY cohort_date'

    // 按（事件 × 窗口）输出 5 个原始聚合列，ARPU/ARPPU 由 service 层相除
    const metricColumns = metricKeys.map(metricKey => {
      return windowParamKeys.map(({ day, paramKey }) => {
        const interval = `INTERVAL {${paramKey}:Int64} DAY`
        return `
  SUM(CASE WHEN metric_key = '${metricKey}' AND revenue_date BETWEEN cohort_date AND cohort_date + ${interval} THEN revenue ELSE 0 END) AS ${wrapFieldWithBacktick(`${metricKey}_cum_revenue_${day}d`)},
  COUNT(DISTINCT CASE WHEN metric_key = '${metricKey}' AND revenue_date BETWEEN cohort_date AND cohort_date + ${interval} THEN entity_id END) AS ${wrapFieldWithBacktick(`${metricKey}_cum_users_${day}d`)},
  SUM(CASE WHEN metric_key = '${metricKey}' AND revenue_date = cohort_date + ${interval} THEN revenue ELSE 0 END) AS ${wrapFieldWithBacktick(`${metricKey}_daily_revenue_${day}d`)},
  COUNT(DISTINCT CASE WHEN metric_key = '${metricKey}' AND revenue_date = cohort_date + ${interval} THEN entity_id END) AS ${wrapFieldWithBacktick(`${metricKey}_daily_users_${day}d`)},
  COUNT(DISTINCT CASE WHEN metric_key = '${metricKey}' AND first_revenue_date = cohort_date + ${interval} THEN entity_id END) AS ${wrapFieldWithBacktick(`${metricKey}_new_users_${day}d`)}`
      }).join(',\n')
    }).join(',\n')

    const sql = `WITH
-- 1. 初始队列：同一用户只计入最早初始事件所属日期，first_initial_time 用于首日顺序过滤
cohort_users AS (
  SELECT
    toDate(MIN(${wrapFieldWithBacktick('$log_time')})) AS cohort_date,
    ${entityIdExpr} AS entity_id,
    MIN(${wrapFieldWithBacktick('$log_time')}) AS first_initial_time${cohortDimensionSelect ? ',\n    ' + cohortDimensionSelect : ''}
  FROM ${tableName}
  WHERE ${timeFilter}
    AND ${initialEventCondition}
    ${globalWhereClause ? `AND ${globalWhereClause}` : ''}
  GROUP BY entity_id
),

-- 2. 营收事件明细：每个营收事件输出 event_i 与 total 两路（total 为各事件合并口径）
revenue_raw AS (
${revenueRawSelects.join('\nUNION ALL\n')}
),

-- 3. 仅保留不早于首次初始事件的营收，按 用户 × 事件 × 天 聚合
revenue_daily AS (
  SELECT
    r.metric_key,
    r.entity_id,
    toDate(r.revenue_time) AS revenue_date,
    SUM(r.revenue) AS revenue
  FROM revenue_raw r
  INNER JOIN cohort_users c
    ON r.entity_id = c.entity_id
    AND r.revenue_time >= c.first_initial_time
  GROUP BY r.metric_key, r.entity_id, toDate(r.revenue_time)
),

-- 4. 每个用户在每个事件上的首次营收日期（用于日新增营收人数）
user_first_revenue AS (
  SELECT metric_key, entity_id, MIN(revenue_date) AS first_revenue_date
  FROM revenue_daily
  GROUP BY metric_key, entity_id
),

-- 5. 队列用户 LEFT JOIN 营收（无营收用户保留一行 NULL metric_key，不丢失初始人数）
base AS (
  SELECT
    c.cohort_date AS cohort_date,
    c.entity_id AS entity_id${dimensionFields.length > 0 ? ',\n    ' + dimensionFields.map(f => `c.${f} AS ${f}`).join(',\n    ') : ''},
    rd.metric_key AS metric_key,
    rd.revenue_date AS revenue_date,
    rd.revenue AS revenue,
    ufr.first_revenue_date AS first_revenue_date
  FROM cohort_users c
  LEFT JOIN revenue_daily rd ON rd.entity_id = c.entity_id
  LEFT JOIN user_first_revenue ufr
    ON ufr.entity_id = c.entity_id AND ufr.metric_key = rd.metric_key
)

SELECT
  cohort_date,
  COUNT(DISTINCT entity_id) AS initial_users${dimensionSelect ? ',\n  ' + dimensionSelect : ''},${metricColumns}
FROM base
${dimensionGroupBy}
ORDER BY cohort_date ASC`

    return { sql, params: sqlParams }
  } catch (error) {
    return { sql: '', params: {}, error: (error as Error).message }
  }
}
