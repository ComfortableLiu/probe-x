const assert = require('node:assert/strict')
const { execSync } = require('node:child_process')
const { mkdirSync } = require('node:fs')
const { resolve } = require('node:path')

const rootDir = resolve(__dirname, '..')
const entryFile = 'apps/data-dashboard-api-service/src/api/user-analysis/UserPropertyAnalysisSqlBuilder.ts'
const bundleFile = resolve(rootDir, 'tmp/.user-property-sql-builder.bundle.cjs')
mkdirSync(resolve(rootDir, 'tmp'), { recursive: true })
execSync(
  `npx esbuild ${entryFile} --bundle --platform=node --format=cjs --tsconfig=apps/data-dashboard-api-service/tsconfig.json --outfile=tmp/.user-property-sql-builder.bundle.cjs`,
  { cwd: rootDir, stdio: 'inherit' },
)
const {
  generateUserPropertyAnalysisSql,
  generateUserPropertySummarySql,
} = require(bundleFile)

const metadata = [
  { propertyName: 'user_id', propertyType: 'string', isBuiltin: true },
  { propertyName: 'province', propertyType: 'string' },
  { propertyName: 'age', propertyType: 'number' },
  { propertyName: 'score', propertyType: 'float' },
  { propertyName: 'active', propertyType: 'boolean' },
  { propertyName: 'registered_at', propertyType: 'date' },
  { propertyName: 'conflicted', propertyType: 'string', typeConflict: true },
]
const baseReq = {
  metric: { type: 'USER_COUNT' },
  filters: [],
  dimensions: [],
}
let passed = 0
function runCase(name, fn) {
  fn()
  passed++
  console.log(`✓ ${name}`)
}
function success(result) {
  assert.equal(result.error, undefined)
  assert.ok(result.sql)
  return result
}
function failure(result, pattern) {
  assert.equal(result.sql, '')
  assert.match(result.error, pattern)
}

runCase('用户数 summary 先取最新快照，无分组时不做外层 GROUP BY', () => {
  const { sql } = success(generateUserPropertySummarySql(baseReq, metadata))
  assert.ok(sql.includes('argMax(profile_json, (updated_at, event_id))'))
  assert.ok(sql.includes('uniqExact((app_id, user_id))'))
  assert.ok(sql.includes('FROM `probe_x`.`users`'))
  assert.equal((sql.match(/GROUP BY/g) || []).length, 1)
})

runCase('去重数支持各标量类型，数值指标只接受数值属性且无有效值返回 NULL', () => {
  for (const propertyName of ['province', 'age', 'score', 'active', 'registered_at']) {
    const result = success(generateUserPropertySummarySql({
      ...baseReq,
      metric: { type: 'DISTINCT_COUNT', propertyName },
    }, metadata))
    assert.ok(result.sql.includes('uniqExactIf('), propertyName)
  }
  for (const type of ['SUM', 'AVG', 'MAX', 'MIN']) {
    const result = success(generateUserPropertySummarySql({
      ...baseReq,
      metric: { type, propertyName: 'score' },
    }, metadata))
    assert.ok(result.sql.includes('countIf('), type)
    assert.ok(result.sql.includes('NULL'), type)
    assert.ok(result.sql.includes(`${type.toLowerCase()}If(`), type)
  }
  failure(generateUserPropertySummarySql({ ...baseReq, metric: { type: 'SUM', propertyName: 'province' } }, metadata), /数值/)
  failure(generateUserPropertySummarySql({ ...baseReq, metric: { type: 'DISTINCT_COUNT', propertyName: 'conflicted' } }, metadata), /冲突/)
})

runCase('多分组输出稳定别名并限制维度和返回行数', () => {
  const { sql } = success(generateUserPropertyAnalysisSql({
    ...baseReq,
    dimensions: [
      { propertyName: 'province', propertyType: 'string' },
      { propertyName: 'age', propertyType: 'number' },
    ],
  }, metadata))
  assert.ok(sql.includes('AS dim_0'))
  assert.ok(sql.includes('AS dim_1'))
  assert.ok(sql.includes('GROUP BY dim_0, dim_1'))
  assert.ok(sql.includes('LIMIT 1001'))
  failure(generateUserPropertyAnalysisSql({
    ...baseReq,
    dimensions: Array.from({ length: 6 }, () => ({ propertyName: 'province', propertyType: 'string' })),
  }, metadata), /最多/)
  failure(generateUserPropertyAnalysisSql({
    ...baseReq,
    dimensions: [
      { propertyName: 'province', propertyType: 'string' },
      { propertyName: 'province', propertyType: 'string' },
    ],
  }, metadata), /重复/)
})

runCase('数值自定义区间为左闭右开，包含其他和空值且校验重叠', () => {
  const { sql, params } = success(generateUserPropertyAnalysisSql({
    ...baseReq,
    dimensions: [{
      propertyName: 'age',
      propertyType: 'number',
      numericMode: 'CUSTOM',
      numericBuckets: [
        { min: null, max: 0 },
        { min: 0, max: 35 },
        { min: 35, max: null },
      ],
    }],
  }, metadata))
  assert.ok(sql.includes('>= {bucket_0_min_0:Float64}') === false, '无界下端不应生成条件')
  assert.ok(sql.includes('< {bucket_0_max_0:Float64}'))
  assert.ok(sql.includes('>= {bucket_0_min_1:Float64}'))
  assert.ok(sql.includes('< {bucket_0_max_1:Float64}'))
  assert.ok(sql.includes('WHEN dim_value_0 IS NOT NULL THEN \'其他\''))
  assert.ok(sql.includes('ELSE NULL END'))
  assert.equal(params.bucket_0_min_1, 0)
  assert.equal(params.bucket_0_max_1, 35)
  failure(generateUserPropertyAnalysisSql({
    ...baseReq,
    dimensions: [{
      propertyName: 'age',
      propertyType: 'number',
      numericMode: 'CUSTOM',
      numericBuckets: [{ min: 0, max: 40 }, { min: 35, max: 50 }],
    }],
  }, metadata), /重叠/)
})

runCase('日期维度支持不汇总及日周月年，显式上海时区和周一起点', () => {
  const cases = {
    NONE: 'JSONExtractString',
    DAY: '%Y-%m-%d',
    WEEK: 'toStartOfWeek',
    MONTH: '%Y-%m',
    YEAR: '%Y',
  }
  for (const [dateGranularity, expected] of Object.entries(cases)) {
    const { sql } = success(generateUserPropertyAnalysisSql({
      ...baseReq,
      dimensions: [{ propertyName: 'registered_at', propertyType: 'date', dateGranularity }],
    }, metadata))
    assert.ok(sql.includes(expected), `${dateGranularity} 缺少 ${expected}`)
    assert.ok(sql.includes('Asia/Shanghai'))
  }
  const { sql } = success(generateUserPropertyAnalysisSql({
    ...baseReq,
    dimensions: [{ propertyName: 'registered_at', propertyType: 'date', dateGranularity: 'WEEK' }],
  }, metadata))
  assert.ok(sql.includes('toStartOfWeek(dim_value_0, 1, \'Asia/Shanghai\')'))
})

runCase('筛选按类型生成，属性名和筛选值全部参数化', () => {
  const maliciousName = 'province`); DROP TABLE users; --'
  const result = success(generateUserPropertySummarySql({
    ...baseReq,
    filters: [
      { propertyName: 'province', propertyType: 'string', compareType: 'EQUAL', propertyValue: ['浙江', '北京'] },
      { propertyName: 'age', propertyType: 'number', compareType: 'RANGE', propertyValue: [18, 60] },
      { propertyName: 'active', propertyType: 'boolean', compareType: 'EQUAL', propertyValue: 0 },
      { propertyName: 'registered_at', propertyType: 'date', compareType: 'EQUAL', propertyValue: '2026-01-01' },
    ],
  }, metadata))
  assert.ok(!result.sql.includes('浙江'))
  assert.ok(Object.values(result.params).includes('浙江'))
  assert.ok(result.sql.includes('IN ('))
  assert.ok(result.sql.includes('BETWEEN'))
  assert.ok(result.sql.includes('toDate('))
  failure(generateUserPropertySummarySql({
    ...baseReq,
    filters: [{ propertyName: maliciousName, propertyType: 'string', compareType: 'EQUAL', propertyValue: 'x' }],
  }, metadata), /不存在/)
  failure(generateUserPropertySummarySql({
    ...baseReq,
    filters: [{ propertyName: 'province', propertyType: 'string', compareType: 'REGEX', propertyValue: '[' }],
  }, metadata), /正则/)
})

runCase('API 拒绝 null、空字符串等伪装的数值和布尔筛选值', () => {
  for (const propertyValue of [null, undefined, '', '   ', false]) {
    failure(generateUserPropertySummarySql({
      ...baseReq,
      filters: [{ propertyName: 'age', propertyType: 'number', compareType: 'EQUAL', propertyValue }],
    }, metadata), /数值/)
  }
  for (const propertyValue of [null, undefined, '', 2, 'yes']) {
    failure(generateUserPropertySummarySql({
      ...baseReq,
      filters: [{ propertyName: 'active', propertyType: 'boolean', compareType: 'EQUAL', propertyValue }],
    }, metadata), /布尔/)
  }
})

runCase('appId 在最新快照子查询中过滤，不依赖客户端属性类型', () => {
  const result = success(generateUserPropertySummarySql({
    ...baseReq,
    appId: 'app-1',
    metric: { type: 'SUM', propertyName: 'age', propertyType: 'string' },
  }, metadata))
  assert.equal(result.params.app_id, 'app-1')
  assert.ok(result.sql.includes('WHERE app_id = {app_id:String}'))
  assert.ok(result.sql.includes('toInt64OrNull'))
})

console.log(`\n用户属性分析 SQL Builder 全部 ${passed} 个用例通过`)
