/**
 * LTV 分析 SQL 构建器测试
 * 运行方式：node scripts/ltv-sql-builder.test.cjs
 */
const assert = require('node:assert/strict')
const { execSync } = require('node:child_process')
const { mkdirSync } = require('node:fs')
const { resolve } = require('node:path')

const rootDir = resolve(__dirname, '..')
const entryFile = 'apps/data-dashboard-api-service/src/api/data-analysis/LtvAnalysisSqlBuilder.ts'
const bundleFile = resolve(rootDir, 'tmp/.ltv-sql-builder.bundle.cjs')

// 先用 esbuild 把 TS 源码打成 cjs bundle（@src/* 路径别名依赖服务的 tsconfig）
mkdirSync(resolve(rootDir, 'tmp'), { recursive: true })
execSync(
  `npx esbuild ${entryFile} --bundle --platform=node --format=cjs --tsconfig=apps/data-dashboard-api-service/tsconfig.json --outfile=tmp/.ltv-sql-builder.bundle.cjs`,
  { cwd: rootDir, stdio: 'inherit' },
)
const { generateLtvAnalysisSql } = require(bundleFile)

const baseReq = {
  initialEvent: { eventName: 'user_register' },
  revenueEvents: [{ eventName: 'purchase', valueProperty: 'amount', coefficient: 0.7 }],
  timeRange: ['2026-10-01', '2026-10-07'],
  ltvWindows: [0, 1],
}

/** 最终 SELECT 的输出列列表（FROM base 之前的片段） */
function finalSelectOf(sql) {
  return sql.slice(sql.lastIndexOf('\nSELECT'), sql.indexOf('FROM base'))
}

/** revenue_raw CTE 的片段 */
function revenueRawOf(sql) {
  return sql.slice(sql.indexOf('revenue_raw AS ('), sql.indexOf('revenue_daily AS ('))
}

/** params 中所有 LTV 窗口参数的值（按插入序，即窗口升序） */
function windowParamValuesOf(params) {
  return Object.entries(params).filter(([key]) => key.includes('window_')).map(([, value]) => value)
}

let passed = 0
function runCase(name, fn) {
  fn()
  passed++
  console.log(`✓ ${name}`)
}

runCase('缺少必填参数时返回 error 且 sql 为空', () => {
  const cases = [
    ['initialEvent.eventName', { ...baseReq, initialEvent: {} }],
    ['revenueEvents 空数组', { ...baseReq, revenueEvents: [] }],
    ['revenueEvents.eventName', { ...baseReq, revenueEvents: [{ valueProperty: 'amount' }] }],
    ['revenueEvents.valueProperty', { ...baseReq, revenueEvents: [{ eventName: 'purchase' }] }],
    ['timeRange', { ...baseReq, timeRange: undefined }],
    ['ltvWindows', { ...baseReq, ltvWindows: undefined }],
  ]
  for (const [field, req] of cases) {
    const result = generateLtvAnalysisSql(req)
    assert.ok(result.error, `缺少 ${field} 应返回 error`)
    assert.equal(result.sql, '', `缺少 ${field} 时 sql 应为空`)
  }
})

runCase('正常请求：最早队列与首日顺序口径、范围延展、窗口乱序输入后输出升序', () => {
  const result = generateLtvAnalysisSql({ ...baseReq, ltvWindows: [7, 0, 1] })
  assert.equal(result.error, undefined)
  assert.ok(result.sql.includes('toDate(MIN(`$log_time`))'), '同一用户应只计入最早初始事件队列')
  assert.ok(
    result.sql.includes('r.revenue_time >= c.first_initial_time'),
    '营收时间不应早于首次初始事件时间戳',
  )
  assert.ok(result.sql.includes('date_add(DAY, 7,'), '营收时间范围应按最大窗口向后延展 7 天')

  const finalSelect = finalSelectOf(result.sql)
  assert.ok(finalSelect.includes('initial_users'), '最终 SELECT 应包含 initial_users')
  const orderedColumns = [
    'event_0_cum_revenue_0d',
    'event_0_cum_revenue_1d',
    'event_0_cum_revenue_7d',
    'total_cum_revenue_0d',
    'total_cum_revenue_1d',
    'total_cum_revenue_7d',
  ]
  let lastIndex = -1
  for (const column of orderedColumns) {
    const index = finalSelect.indexOf(column)
    assert.ok(index > lastIndex, `最终 SELECT 中 ${column} 应按窗口升序排在前一列之后`)
    lastIndex = index
  }
  assert.deepEqual(windowParamValuesOf(result.params), [0, 1, 7], '窗口参数值应为升序的 0/1/7')
})

runCase('多营收事件：revenue_raw 生成事件与 total 四段明细，系数参数化且默认值为 1', () => {
  const result = generateLtvAnalysisSql({
    ...baseReq,
    revenueEvents: [
      { eventName: 'purchase', valueProperty: 'amount', coefficient: 0.7 },
      { eventName: 'subscribe', valueProperty: 'price' },
    ],
  })
  assert.equal(result.error, undefined)
  const revenueRaw = revenueRawOf(result.sql)
  for (const metricKey of ['event_0', 'event_1', 'total']) {
    assert.ok(revenueRaw.includes(`'${metricKey}' AS metric_key`), `revenue_raw 应包含 ${metricKey} metric_key`)
  }
  assert.equal(revenueRaw.split('\nUNION ALL\n').length, 4, '两个营收事件应生成四段 UNION ALL 明细')
  assert.ok(Object.values(result.params).includes(0.7), '系数 0.7 应写入 params 而非直接拼接进 SQL')
  const defaultCoefficient = Object.entries(result.params)
    .find(([key]) => key.includes('coefficient_1_'))
  assert.ok(defaultCoefficient, '第二个营收事件应生成系数参数')
  assert.equal(defaultCoefficient[1], 1, '未提供系数时应默认使用 1')
  assert.ok(
    revenueRaw.includes('toFloat64OrZero(toString(`amount`))') && revenueRaw.includes('toFloat64OrZero(toString(`price`))'),
    '金额属性应统一 toString 后用 toFloat64OrZero 兼容数值列与字符串列',
  )
})

runCase('维度字段：cohort_users 取首个初始事件属性值，最终 SELECT 输出维度且无连续逗号', () => {
  const result = generateLtvAnalysisSql({ ...baseReq, dimension: ['$zoon'] })
  assert.equal(result.error, undefined)
  const cohortUsers = result.sql.slice(result.sql.indexOf('cohort_users AS ('), result.sql.indexOf('revenue_raw AS ('))
  assert.ok(
    cohortUsers.includes('argMin(`$zoon`, `$log_time`)'),
    'cohort_users 应以 argMin 取首次初始事件的维度属性值',
  )
  const finalSelect = finalSelectOf(result.sql)
  assert.ok(finalSelect.includes('`$zoon`'), '最终 SELECT 应包含 `$zoon` 维度列')
  assert.ok(!finalSelect.includes(',,'), '最终 SELECT 不应出现连续逗号')
})

runCase('窗口 0 表示当日且合法，非法窗口被过滤，全部非法时返回 error', () => {
  const mixed = generateLtvAnalysisSql({ ...baseReq, ltvWindows: [0, -1, 400, 1.5] })
  assert.equal(mixed.error, undefined)
  assert.ok(mixed.sql.includes('event_0_cum_revenue_0d'), '窗口 0 应保留并输出当日累计营收列')
  for (const filtered of [
    'event_0_cum_revenue_-1d',
    'event_0_cum_revenue_400d',
    'event_0_cum_revenue_1.5d',
  ]) {
    assert.ok(!mixed.sql.includes(filtered), `非法窗口列 ${filtered} 应被过滤`)
  }
  assert.deepEqual(windowParamValuesOf(mixed.params), [0], '混合窗口参数应只剩合法值 0')

  const allInvalid = generateLtvAnalysisSql({ ...baseReq, ltvWindows: [-1, 400, 1.5] })
  assert.ok(allInvalid.error, '全部窗口非法时应返回 error')
  assert.equal(allInvalid.sql, '', '全部窗口非法时 sql 应为空')
})

console.log(`\nLTV 分析 SQL 构建器全部 ${passed} 个用例通过`)
