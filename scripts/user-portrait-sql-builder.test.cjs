const assert = require('node:assert/strict')
const { execSync } = require('node:child_process')
const { mkdirSync, writeFileSync } = require('node:fs')
const { resolve } = require('node:path')

const rootDir = resolve(__dirname, '..')
const tmpDir = resolve(rootDir, 'tmp')
mkdirSync(tmpDir, { recursive: true })

const modulesDir = 'apps/data-dashboard-api-service/src/api/user-analysis/portrait'
const entryRel = 'tmp/.user-portrait-sql-builder-entry.ts'
const entryAbs = resolve(rootDir, entryRel)
writeFileSync(entryAbs, [
  `export * from '../${modulesDir}/portrait-sql-utils'`,
  `export * from '../${modulesDir}/audience-rule-sql-builder'`,
  `export * from '../${modulesDir}/portrait-dimension-sql-builder'`,
  `export * from '../${modulesDir}/portrait-result-assembler'`,
  '',
].join('\n'), 'utf8')

execSync(
  `npx esbuild ${entryRel} --bundle --platform=node --format=cjs --tsconfig=apps/data-dashboard-api-service/tsconfig.json --outfile=tmp/.user-portrait-sql-builder.bundle.cjs`,
  { cwd: rootDir, stdio: 'inherit' },
)

const mod = require(resolve(rootDir, 'tmp/.user-portrait-sql-builder.bundle.cjs'))

let passed = 0
function runCase(name, fn) {
  fn()
  passed++
  console.log(`✓ ${name}`)
}

function assertAllParamsBound(result) {
  assert.ok(result && typeof result === 'object', '结果必须是对象')
  assert.equal(result.error, undefined, `SQL 生成失败: ${result.error}`)
  assert.ok(typeof result.sql === 'string' && result.sql.length > 0, 'SQL 不能为空')
  assert.ok(result.params && typeof result.params === 'object', 'params 必须是对象')
  const keysInSql = new Set()
  for (const m of result.sql.matchAll(/\{([a-zA-Z0-9_]+):/g)) {
    keysInSql.add(m[1])
    assert.ok(
      Object.prototype.hasOwnProperty.call(result.params, m[1]),
      `SQL 占位符 ${m[1]} 未在 params 中绑定: ${result.sql}`,
    )
  }
  for (const key of Object.keys(result.params)) {
    assert.ok(keysInSql.has(key), `params 中存在 SQL 未引用的多余参数 ${key}`)
  }
  return result
}

function expectError(fn, pattern) {
  assert.throws(fn, err => {
    assert.ok(err instanceof Error, '应抛出 Error 实例')
    assert.ok(err.message.length > 0, '错误消息不能为空')
    if (pattern) assert.match(err.message, pattern)
    return true
  })
}

function expectSqlError(result, pattern) {
  assert.equal(result.sql, '', `出错时 sql 应为空，实际: ${result.sql}`)
  assert.equal(typeof result.error, 'string', '出错时 error 应为字符串')
  assert.ok(result.error.length > 0, 'error 不应为空字符串')
  if (pattern) assert.match(result.error, pattern)
}

function countMultiIfArgs(expr) {
  assert.ok(expr.startsWith('multiIf(') && expr.endsWith(')'), `不是 multiIf 表达式: ${expr}`)
  const inner = expr.slice('multiIf('.length, -1)
  let depth = 0
  let inQuote = false
  let count = 1
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (ch === "'") inQuote = !inQuote
    if (!inQuote) {
      if (ch === '(') depth++
      else if (ch === ')') depth--
      else if (ch === ',' && depth === 0) count++
    }
  }
  assert.equal(inQuote, false, `单引号未闭合: ${expr}`)
  assert.equal(depth, 0, `括号未闭合: ${expr}`)
  assert.ok(count % 2 === 1, `multiIf 参数个数必须为奇数，实际 ${count}: ${expr}`)
  return count
}

function extractPlaceholders(sqlFragment) {
  return [...sqlFragment.matchAll(/\{([a-zA-Z0-9_]+):([^}]+)\}/g)].map(m => ({ key: m[1], chType: m[2] }))
}

const META_PROPERTY_TYPES = {
  STRING: 'string',
  NUMBER: 'number',
  FLOAT: 'float',
  BOOLEAN: 'boolean',
  DATE: 'date',
}

const userPropList = [
  { propertyName: 'age', propertyType: 'number' },
  { propertyName: 'score', propertyType: 'float' },
  { propertyName: 'province', propertyType: 'string' },
  { propertyName: 'city', propertyType: 'string' },
  { propertyName: 'gender', propertyType: 'string' },
  { propertyName: 'active', propertyType: 'boolean' },
  { propertyName: 'registered_at', propertyType: 'date' },
  { propertyName: 'conflicted_prop', propertyType: 'string', typeConflict: true },
]

const eventPropList = [
  { propertyName: 'amount', propertyType: 'float' },
  { propertyName: 'qty', propertyType: 'number' },
  { propertyName: 'channel', propertyType: 'string' },
  { propertyName: 'is_new', propertyType: 'boolean' },
  { propertyName: 'pay_date', propertyType: 'date' },
]

const displayBase = {
  chartType: 'BAR', viewMode: 'INDEPENDENT', sortRule: 'DEFAULT', topN: 20, showTgi: false,
}

function makeUserMeta() {
  return mod.buildUserMetaMap(userPropList)
}

function makeEventMeta() {
  return mod.buildEventMetaMap(eventPropList)
}

const simpleRule = {
  conditionGroups: [{
    logic: 'AND',
    conditions: [{
      type: 'PROPERTY',
      filter: { propertyName: 'city', propertyType: 'string', compareType: 'EQUAL', propertyValue: '上海' },
    }],
  }],
}

// ---------- 0. 导出契约核对 ----------
runCase('导出契约：36 个导出函数与关键常量名称全部存在', () => {
  const fnNames = [
    'createSqlSession', 'bindParam', 'pickUsedParams', 'isValidDateOnly', 'addCalendarDays',
    'getYesterdayDateStr', 'validateDateRange', 'buildServiceTimeCondition', 'buildLatestUsersSubquery',
    'buildBaseUsersSubquery', 'buildSampledUserSetSubquery', 'profilePropertyExpr', 'buildUserPropertyFilterSql',
    'eventColumnPropertyExpr', 'buildEventFilterSql', 'validateNumericBuckets', 'numericBucketLabel',
    'buildNumericBucketExprs', 'buildPropertyGroupingExprs', 'buildDefaultNumericBuckets',
    'buildEventMetaMap', 'buildUserMetaMap', 'validateAudienceRule', 'buildRuleUserSetSubquery',
    'generateRuleUserSetSql', 'generateSegmentMemberUserSetSql', 'generateSegmentMemberInsertSql',
    'validatePortraitQueryInput', 'generateDimensionQuantilePrequerySql', 'generateDimensionCrossTopPrequerySql',
    'generateDimensionDistributionSql',
    'computeRatio', 'computeTgi', 'assembleDimensionResult', 'getDimensionTitle', 'pickSignificantFeatures',
  ]
  assert.equal(fnNames.length, 36)
  for (const name of fnNames) {
    assert.equal(typeof mod[name], 'function', `缺少导出函数 ${name}`)
  }
  assert.equal(mod.TIMEZONE, 'Asia/Shanghai')
  assert.equal(mod.PORTRAIT_BASELINE_CROWD_ID, '__baseline__')
  assert.equal(mod.MAX_PORTRAIT_CROSS_AXIS_LIMIT, 50)
  assert.equal(mod.MAX_PORTRAIT_RULE_CONDITIONS, 100)
  assert.equal(mod.MAX_PORTRAIT_RULE_GROUPS, 20)
  assert.deepEqual(mod.createSqlSession(), { params: {}, seq: 0 })
})

// ---------- 1. 日期、时区、pickUsedParams、bindParam ----------
runCase('日期与时区边界：东八区昨日、UTC 日历加减、严格 YYYY-MM-DD 校验', () => {
  assert.equal(mod.getYesterdayDateStr(new Date('2026-12-22T15:59:59Z')), '2026-12-21')
  assert.equal(mod.getYesterdayDateStr(new Date('2026-12-22T16:00:00Z')), '2026-12-22')
  assert.equal(mod.getYesterdayDateStr(new Date('2026-12-22T16:30:00Z')), '2026-12-22')
  assert.equal(mod.addCalendarDays('2026-12-31', 1), '2027-01-01')
  assert.equal(mod.addCalendarDays('2024-02-28', 1), '2024-02-29')
  assert.equal(mod.addCalendarDays('2026-03-01', -1), '2026-02-28')
  assert.equal(mod.addCalendarDays('2026-01-01', -1), '2025-12-31')
  assert.equal(mod.isValidDateOnly('2026-02-30'), false)
  assert.equal(mod.isValidDateOnly('2026-2-3'), false)
  assert.equal(mod.isValidDateOnly('2026-12-22'), true)
  assert.equal(mod.isValidDateOnly('2024-02-29'), true)
  assert.equal(mod.isValidDateOnly('2026-02-29'), false)
  assert.equal(mod.isValidDateOnly('2026-12-22 '), false)
  assert.equal(mod.isValidDateOnly(null), false)
  assert.equal(mod.isValidDateOnly(20261222), false)

  assert.deepEqual(mod.validateDateRange(['2026-01-01', '2026-01-05']), ['2026-01-01', '2026-01-05'])
  assert.deepEqual(mod.validateDateRange(['2026-01-05', '2026-01-05'], '2026-01-05'), ['2026-01-05', '2026-01-05'])
  expectError(() => mod.validateDateRange(['2026-01-05', '2026-01-01']), /日期|开始|结束/)
  expectError(() => mod.validateDateRange(['2026-01-01']), /时间范围|日期/)
  expectError(() => mod.validateDateRange(['2026-02-30', '2026-03-01']), /日期/)
  expectError(() => mod.validateDateRange(['2026-01-01', '2026-01-10'], '2026-01-05'), /昨日/)

  const s = mod.createSqlSession()
  const cond = mod.buildServiceTimeCondition(s, ['2026-12-01', '2026-12-31'])
  assert.match(
    cond,
    /^`\$service_time` >= toDateTime64\(\{[a-zA-Z0-9_]+:String\}, 3, 'Asia\/Shanghai'\) AND `\$service_time` < toDateTime64\(\{[a-zA-Z0-9_]+:String\}, 3, 'Asia\/Shanghai'\)$/,
  )
  const phs = extractPlaceholders(cond)
  assert.equal(phs.length, 2)
  assert.equal(s.params[phs[0].key], '2026-12-01 00:00:00.000')
  assert.equal(s.params[phs[1].key], '2027-01-01 00:00:00.000')
})

runCase('pickUsedParams 只保留 SQL 引用键，bindParam 清洗前缀且 key 唯一', () => {
  const picked = mod.pickUsedParams(
    'SELECT * FROM t WHERE a = {a:String} AND b IN {b:Array(String)} AND a2 = {a:String}',
    { a: 'x', b: ['y'], c: [['k', 1]], unused: 'drop_me' },
  )
  assert.deepEqual(picked, { a: 'x', b: ['y'] })

  const s = mod.createSqlSession()
  const p1 = mod.bindParam(s, 'prop', 'v1', 'String')
  const p2 = mod.bindParam(s, 'prop!', 'v2', 'Float64')
  const p3 = mod.bindParam(s, '9bad prefix', 5, 'UInt32')
  for (const p of [p1, p2, p3]) assert.match(p, /^\{[a-zA-Z_][a-zA-Z0-9_]*:(String|Float64|UInt32)\}$/)
  const k1 = p1.slice(1, p1.indexOf(':'))
  const k2 = p2.slice(1, p2.indexOf(':'))
  const k3 = p3.slice(1, p3.indexOf(':'))
  assert.notEqual(k1, k2)
  assert.notEqual(k2, k3)
  assert.equal(s.params[k1], 'v1')
  assert.equal(s.params[k2], 'v2')
  assert.equal(s.params[k3], 5)
})

// ---------- 用户基础集与抽样子查询 ----------
runCase('基础用户子查询、快照截止日期与抽样校验', () => {
  const s = mod.createSqlSession()
  const latest = mod.buildLatestUsersSubquery({ appId: ' app-1 ', profileAsOf: '2026-12-21' }, s)
  assert.ok(latest.includes('argMax(profile_json, (updated_at, event_id)) AS profile_json'))
  assert.ok(latest.includes('argMax(web_site, (updated_at, event_id)) AS web_site'))
  assert.ok(latest.includes('FROM `probe_x`.`users`'))
  assert.ok(latest.includes('GROUP BY app_id, user_id'))
  assert.ok(latest.includes("toDateTime64({"))
  assert.ok(Object.values(s.params).includes('app-1'))
  assert.ok(Object.values(s.params).includes('2026-12-22 00:00:00.000'))

  const s2 = mod.createSqlSession()
  const base = mod.buildBaseUsersSubquery({}, s2)
  assert.ok(base.includes('concat(app_id, \'|\', user_id) AS user_key'))
  assert.ok(base.includes('concat(web_site, \'|\', user_id) AS event_match_key'))
  assert.ok(base.includes('AS latest_u'))
  assert.ok(!base.includes('WHERE'))

  expectError(() => mod.buildLatestUsersSubquery({ appId: '   ' }, mod.createSqlSession()), /appId/)
  expectError(() => mod.buildLatestUsersSubquery({ profileAsOf: '2026-02-30' }, mod.createSqlSession()), /日期|YYYY/)

  const ss = mod.createSqlSession()
  assert.equal(mod.buildSampledUserSetSubquery('SELECT user_key FROM t', undefined, ss), 'SELECT user_key FROM t')
  assert.equal(mod.buildSampledUserSetSubquery('SELECT user_key FROM t', 1, ss), 'SELECT user_key FROM t')
  const sampled = mod.buildSampledUserSetSubquery('SELECT user_key FROM t', 0.1, ss)
  assert.ok(sampled.includes('cityHash64(user_key) % 10000 <'))
  assert.ok(Object.values(ss.params).includes(1000))
  expectError(() => mod.buildSampledUserSetSubquery('SELECT 1', 0, mod.createSqlSession()), /抽样/)
  expectError(() => mod.buildSampledUserSetSubquery('SELECT 1', 1.2, mod.createSqlSession()), /抽样/)
  expectError(() => mod.buildSampledUserSetSubquery('SELECT 1', 0.00001, mod.createSqlSession()), /抽样比例过低/)
  expectError(() => mod.buildSampledUserSetSubquery('', 0.5, mod.createSqlSession()), /用户集|非空/)
})

// ---------- 3. 数值区间与默认分桶 ----------
runCase('validateNumericBuckets 边界与相邻半开区间', () => {
  mod.validateNumericBuckets([{ min: 0, max: 10 }, { min: 10, max: 20 }])
  mod.validateNumericBuckets([{ min: null, max: 0 }, { min: 0, max: null }])
  expectError(() => mod.validateNumericBuckets([{ min: 0, max: 15 }, { min: 10, max: 20 }]), /重叠/)
  expectError(() => mod.validateNumericBuckets([{ min: 10, max: 10 }]), /大于|区间/)
  expectError(() => mod.validateNumericBuckets([{ min: 20, max: 10 }]), /大于|区间/)
  expectError(() => mod.validateNumericBuckets([{ min: null, max: null }]), /边界/)
  expectError(() => mod.validateNumericBuckets([]), /区间/)
  expectError(() => mod.validateNumericBuckets(Array.from({ length: 21 }, (_, i) => ({ min: i * 2, max: i * 2 + 1 }))), /20/)
  expectError(() => mod.validateNumericBuckets([{ min: NaN, max: 10 }]), /数字/)
  expectError(() => mod.validateNumericBuckets([{ min: 0, max: Infinity }]), /数字/)
  expectError(() => mod.validateNumericBuckets([{ min: '0', max: 10 }]), /数字/)

  assert.equal(mod.numericBucketLabel({ min: 0, max: 10 }), '[0, 10)')
  assert.equal(mod.numericBucketLabel({ min: null, max: 5, label: '  小于5  ' }), '小于5')
  assert.equal(mod.numericBucketLabel({ min: 5, max: null }), '[5, +∞)')
  assert.equal(mod.numericBucketLabel({ min: null, max: null }), '[-∞, +∞)')
})

runCase('buildNumericBucketExprs 生成 multiIf、严格上界 < 且 label 全部参数化', () => {
  const s = mod.createSqlSession()
  const evilLabel = "危险label' OR 1=1 --"
  const { keyExpr, labelExpr } = mod.buildNumericBucketExprs('age_val', [
    { min: null, max: 10 },
    { min: 10, max: 20, label: evilLabel },
    { min: 20, max: null },
  ], s)

  assert.equal(countMultiIfArgs(keyExpr), 9)
  assert.equal(countMultiIfArgs(labelExpr), 9)
  assert.ok(keyExpr.startsWith('multiIf(age_val IS NULL, \'__unknown__\', '))
  assert.ok(keyExpr.includes("'r_0'"))
  assert.ok(keyExpr.includes("'r_1'"))
  assert.ok(keyExpr.includes("'r_2'"))
  assert.ok(keyExpr.endsWith(", '__other__')"))
  assert.ok(!keyExpr.includes('BETWEEN') && !labelExpr.includes('BETWEEN'))
  assert.ok(keyExpr.includes('age_val < {'))
  assert.ok(keyExpr.includes('age_val >= {'))

  const maxPlaceholders = [...keyExpr.matchAll(/age_val < \{([a-zA-Z0-9_]+):Float64\}/g)].map(m => m[1])
  assert.equal(maxPlaceholders.length, 2)
  assert.equal(s.params[maxPlaceholders[0]], '10')
  assert.equal(s.params[maxPlaceholders[1]], '20')

  assert.ok(!labelExpr.includes(evilLabel) && !keyExpr.includes(evilLabel))
  assert.ok(Object.values(s.params).includes(evilLabel))
  assert.ok(Object.values(s.params).includes('未知'))
  assert.ok(Object.values(s.params).includes('其他'))
  assert.ok(Object.values(s.params).includes('[-∞, 10)'))

  const sSkip = mod.createSqlSession()
  const allExpr = mod.buildNumericBucketExprs('v', [{ min: null, max: null, label: '全部' }], sSkip, { skipValidation: true })
  assert.ok(allExpr.keyExpr.includes('1 = 1'))
  expectError(() => mod.buildNumericBucketExprs('v', [{ min: null, max: null }], mod.createSqlSession()), /边界/)
})

runCase('buildDefaultNumericBuckets 全部手算字面量用例', () => {
  assert.deepEqual(
    mod.buildDefaultNumericBuckets([2, 2.4, 8], { nonNegativeInteger: true }),
    [
      { min: null, max: 2, label: '0-1' },
      { min: 2, max: 3, label: '2' },
      { min: 3, max: 8, label: '3-7' },
      { min: 8, max: null, label: '≥ 8' },
    ],
  )
  assert.deepEqual(mod.buildDefaultNumericBuckets([0, 0, 0, 0], { nonNegativeInteger: true }), [{ min: null, max: 1, label: '0' }])
  assert.deepEqual(mod.buildDefaultNumericBuckets([], { nonNegativeInteger: true }), [{ min: null, max: 1, label: '0' }])
  assert.deepEqual(mod.buildDefaultNumericBuckets([-3, 0, NaN, Infinity], { nonNegativeInteger: true }), [{ min: null, max: 1, label: '0' }])
  assert.deepEqual(
    mod.buildDefaultNumericBuckets([1, 1], { nonNegativeInteger: true }),
    [{ min: null, max: 1, label: '0' }, { min: 1, max: null, label: '≥ 1' }],
  )
  assert.deepEqual(
    mod.buildDefaultNumericBuckets([1, 3], { nonNegativeInteger: true }),
    [{ min: null, max: 1, label: '0' }, { min: 1, max: 3, label: '1-2' }, { min: 3, max: null, label: '≥ 3' }],
  )
  assert.deepEqual(
    mod.buildDefaultNumericBuckets([10, 20, 30, 40]),
    [
      { min: null, max: 10 },
      { min: 10, max: 20 },
      { min: 20, max: 30 },
      { min: 30, max: 40 },
      { min: 40, max: null },
    ],
  )
  assert.deepEqual(
    mod.buildDefaultNumericBuckets([5, 5, 5, 5]),
    [{ min: null, max: 5, label: '< 5' }, { min: 5, max: null, label: '≥ 5' }],
  )
  assert.deepEqual(mod.buildDefaultNumericBuckets([]), [{ min: null, max: null, label: '全部' }])
  assert.deepEqual(mod.buildDefaultNumericBuckets([NaN, Infinity]), [{ min: null, max: null, label: '全部' }])
  assert.deepEqual(
    mod.buildDefaultNumericBuckets([1.23456]),
    [{ min: null, max: 1.235, label: '< 1.235' }, { min: 1.235, max: null, label: '≥ 1.235' }],
  )
  assert.deepEqual(
    mod.buildDefaultNumericBuckets([1.4, 1.6, 3.5], { integerOnly: true }),
    [{ min: null, max: 1 }, { min: 1, max: 2 }, { min: 2, max: 4 }, { min: 4, max: null }],
  )
})

runCase('buildPropertyGroupingExprs 各类型分组 key/label 规则与防呆', () => {
  const s = mod.createSqlSession()
  const boolRes = mod.buildPropertyGroupingExprs('b_val', 'b_str', 'boolean', { numericMode: 'DEFAULT' }, s)
  assert.equal(countMultiIfArgs(boolRes.keyExpr), 3)
  assert.equal(countMultiIfArgs(boolRes.labelExpr), 5)
  assert.match(boolRes.labelExpr, /^multiIf\(b_val IS NULL, \{[a-zA-Z0-9_]+:String\}, b_val = 1, \{[a-zA-Z0-9_]+:String\}, \{[a-zA-Z0-9_]+:String\}\)$/)
  assert.ok(Object.values(s.params).includes('未知'))
  assert.ok(Object.values(s.params).includes('是'))
  assert.ok(Object.values(s.params).includes('否'))

  const strRes = mod.buildPropertyGroupingExprs('s_val', 's_str', 'string', { numericMode: 'DISCRETE' }, mod.createSqlSession())
  assert.ok(strRes.keyExpr.includes("concat('s_', s_val)"))

  const numRes = mod.buildPropertyGroupingExprs('n_val', 'n_str', 'number', { numericMode: 'DISCRETE' }, mod.createSqlSession())
  assert.ok(numRes.keyExpr.includes("concat('n_', toString(n_val))"))

  const weekRes = mod.buildPropertyGroupingExprs('d_val', 'd_str', 'date', { dateGranularity: 'WEEK' }, mod.createSqlSession())
  assert.ok(weekRes.keyExpr.includes("toStartOfWeek(d_val, 1, 'Asia/Shanghai')"))
  assert.ok(weekRes.keyExpr.includes("concat('d_', "))
  assert.ok(weekRes.keyExpr.includes("'%Y-%m-%d'"))

  expectError(() => mod.buildPropertyGroupingExprs('n_val', 'n_str', 'number', { numericMode: 'DEFAULT' }, mod.createSqlSession()), /数值默认区间尚未完成分桶计算/)
  expectError(() => mod.buildPropertyGroupingExprs('s_val', 's_str', 'string', { numericMode: 'CUSTOM', numericBuckets: [{ min: 0, max: 1 }] }, mod.createSqlSession()), /只有数值属性支持自定义数值区间/)
  expectError(() => mod.buildPropertyGroupingExprs('b_val', 'b_str', 'boolean', { numericMode: 'CUSTOM', numericBuckets: [{ min: 0, max: 1 }] }, mod.createSqlSession()), /只有数值属性支持自定义数值区间/)
  expectError(() => mod.buildPropertyGroupingExprs('s_val', 's_str', 'string', { dateGranularity: 'DAY' }, mod.createSqlSession()), /日期/)
  expectError(() => mod.buildPropertyGroupingExprs('d_val', 'd_str', 'date', { dateGranularity: 'HOUR' }, mod.createSqlSession()), /日期|粒度/)
})

// ---------- 筛选 SQL 与事件属性表达式 ----------
runCase('用户与事件筛选 SQL：user_id 字符串处理、类型以元数据为准、防注入与布尔/日期/正则规则', () => {
  const s = mod.createSqlSession()
  const userIdFilter = mod.buildUserPropertyFilterSql(
    { propertyName: 'user_id', propertyType: 'number', compareType: 'EQUAL', propertyValue: 0 },
    { propertyName: 'user_id', propertyType: 'string', isBuiltin: true },
    s,
    { profile: 'u.profile_json', userId: 'u.user_id' },
  )
  assert.ok(userIdFilter.includes('u.user_id IN ({'))
  assert.ok(!userIdFilter.includes('JSONExtract'))
  assert.ok(Object.values(s.params).includes('0'))

  const userMeta = makeUserMeta()
  const province = userMeta.get('province')
  const containsFakeType = mod.buildUserPropertyFilterSql(
    { propertyName: 'province', propertyType: 'number', compareType: 'CONTAINS', propertyValue: '浙' },
    province,
    mod.createSqlSession(),
    { profile: 'u.profile_json', userId: 'u.user_id' },
  )
  assert.ok(containsFakeType.includes('position('))
  assert.ok(!containsFakeType.includes('CONTAINS'))
  expectError(() => mod.buildUserPropertyFilterSql(
    { propertyName: 'province', propertyType: 'number', compareType: 'GREATER_THAN', propertyValue: 3 },
    province,
    mod.createSqlSession(),
    { profile: 'u.profile_json', userId: 'u.user_id' },
  ), /大小比较|数值/)

  const dateRange = mod.buildUserPropertyFilterSql(
    { propertyName: 'registered_at', propertyType: 'date', compareType: 'RANGE', propertyValue: ['2026-01-01', '2026-01-31'] },
    userMeta.get('registered_at'),
    mod.createSqlSession(),
    { profile: 'u.profile_json', userId: 'u.user_id' },
  )
  assert.ok(dateRange.includes('INTERVAL 1 DAY'))
  assert.ok(dateRange.includes('parseDateTime64BestEffortOrNull('))

  expectError(() => mod.buildEventFilterSql(
    { propertyName: 'active', propertyType: 'boolean', compareType: 'EQUAL', propertyValue: 'yes' },
    { propertyName: 'is_new', propertyType: 'boolean' },
    mod.createSqlSession(),
  ), /布尔/)
  const boolSql = mod.buildEventFilterSql(
    { propertyName: 'is_new', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'true' },
    { propertyName: 'is_new', propertyType: 'boolean' },
    (() => { const ss = mod.createSqlSession(); global.__lastBoolSession = ss; return ss })(),
  )
  assert.ok(boolSql.includes('`is_new` IN ({'))
  assert.ok(Object.values(global.__lastBoolSession.params).includes(1))

  expectError(() => mod.buildEventFilterSql(
    { propertyName: 'bad`col', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'x' },
    { propertyName: 'bad`col', propertyType: 'string' },
    mod.createSqlSession(),
  ), /属性名|合法/)
  expectError(() => mod.buildEventFilterSql(
    { propertyName: '$uid', propertyType: 'string', compareType: 'EQUAL', propertyValue: '1' },
    { propertyName: '$uid', propertyType: 'string' },
    mod.createSqlSession(),
  ), /属性名|合法/)

  const regS = mod.createSqlSession()
  const regSql = mod.buildEventFilterSql(
    { propertyName: 'channel', propertyType: 'string', compareType: 'REGEX', propertyValue: '^pay_.*$' },
    { propertyName: 'channel', propertyType: 'string' },
    regS,
  )
  assert.ok(regSql.includes('match(`channel`, {'))
  expectError(() => mod.buildEventFilterSql(
    { propertyName: 'channel', propertyType: 'string', compareType: 'REGEX', propertyValue: '[' },
    { propertyName: 'channel', propertyType: 'string' },
    mod.createSqlSession(),
  ), /正则/)
  expectError(() => mod.buildEventFilterSql(
    { propertyName: 'channel', propertyType: 'string', compareType: 'REGEX', propertyValue: 'a'.repeat(201) },
    { propertyName: 'channel', propertyType: 'string' },
    mod.createSqlSession(),
  ), /正则/)

  const evExpr = mod.eventColumnPropertyExpr({ propertyName: 'amount', propertyType: 'float' }, mod.createSqlSession())
  assert.equal(evExpr.col, '`amount`')
  assert.deepEqual(evExpr.expr, {
    value: '`amount`', valid: '`amount` IS NOT NULL', stringValue: 'toString(`amount`)', raw: 'toString(`amount`)',
  })
  assert.equal(typeof META_PROPERTY_TYPES.FLOAT, 'string')
})

// ---------- 5. 规则校验 ----------
runCase('validateAudienceRule 严格校验各非法规则分支', () => {
  const validRule = {
    conditionGroups: [{
      logic: 'OR',
      conditions: [
        { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'GTE' === 'GTE' ? 'GREATER_THAN_OR_EQUAL' : '', propertyValue: 18 } },
        { type: 'BEHAVIOR', eventName: 'pay', aggregator: 'SUM', metricPropertyName: 'amount', compareType: 'GT', compareValue: -5, timeRange: ['2026-12-01', '2026-12-20'] },
        { type: 'BEHAVIOR', eventName: 'click', aggregator: 'COUNT', compareType: 'EQ', compareValue: 0, timeRange: ['2026-12-01', '2026-12-20'] },
        { type: 'BEHAVIOR', eventName: 'login', aggregator: 'DID', timeRange: ['2026-12-01', '2026-12-20'] },
        { type: 'BEHAVIOR', eventName: 'logout', aggregator: 'DID_NOT', timeRange: ['2026-12-01', '2026-12-20'] },
      ],
    }],
    appId: 'app-1',
    profileAsOf: '2026-12-20',
  }
  mod.validateAudienceRule(validRule)

  expectError(() => mod.validateAudienceRule(null))
  expectError(() => mod.validateAudienceRule([]))
  expectError(() => mod.validateAudienceRule({ conditionGroups: [] }), /条件组/)
  expectError(() => mod.validateAudienceRule({
    conditionGroups: Array.from({ length: 21 }, () => ({ logic: 'AND', conditions: [{ type: 'PROPERTY', filter: { propertyName: 'age', compareType: 'EQUAL', propertyValue: 1 } }] })),
  }), /20/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [] }] }), /条件/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'XOR', conditions: [{ type: 'PROPERTY', filter: { propertyName: 'age', compareType: 'EQUAL', propertyValue: 1 } }] }] }), /logic|逻辑|AND/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [{ type: 'COHORT', filter: {} }] }] }), /条件类型/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [{ type: 'PROPERTY', filter: { propertyName: '', compareType: 'EQUAL', propertyValue: 1 } }] }] }), /属性/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [{ type: 'PROPERTY', filter: { propertyName: 'age', compareType: 'BAD_OP', propertyValue: 1 } }] }] }), /比较/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [{ type: 'BEHAVIOR', eventName: '  ', aggregator: 'DID', timeRange: ['2026-12-01', '2026-12-20'] }] }] }), /事件/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [{ type: 'BEHAVIOR', eventName: 'x'.repeat(256), aggregator: 'DID', timeRange: ['2026-12-01', '2026-12-20'] }] }] }), /事件/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [{ type: 'BEHAVIOR', eventName: 'pay', aggregator: 'COUNT', compareValue: 1, timeRange: ['2026-12-01', '2026-12-20'] }] }] }), /比较/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [{ type: 'BEHAVIOR', eventName: 'pay', aggregator: 'COUNT', compareType: 'GT', timeRange: ['2026-12-01', '2026-12-20'] }] }] }), /比较|整数/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [{ type: 'BEHAVIOR', eventName: 'pay', aggregator: 'COUNT', compareType: 'GT', compareValue: -1, timeRange: ['2026-12-01', '2026-12-20'] }] }] }), /整数|大于/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [{ type: 'BEHAVIOR', eventName: 'pay', aggregator: 'COUNT', compareType: 'GT', compareValue: 1.5, timeRange: ['2026-12-01', '2026-12-20'] }] }] }), /整数/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [{ type: 'BEHAVIOR', eventName: 'pay', aggregator: 'SUM', compareType: 'GT', compareValue: 1, timeRange: ['2026-12-01', '2026-12-20'] }] }] }), /metricPropertyName|指标属性|属性/)
  expectError(() => mod.validateAudienceRule({ conditionGroups: [{ logic: 'AND', conditions: [{ type: 'BEHAVIOR', eventName: 'pay', aggregator: 'BAD', timeRange: ['2026-12-01', '2026-12-20'] }] }] }), /聚合/)
  expectError(() => mod.validateAudienceRule({ ...validRule, appId: '' }), /appId/)
  expectError(() => mod.validateAudienceRule({ ...validRule, profileAsOf: '2026-13-01' }), /日期|profileAsOf/)
})

// ---------- 6. generateRuleUserSetSql ----------
runCase('generateRuleUserSetSql 复杂多组规则、抽样、行为聚合映射与参数隔离', () => {
  const rule = {
    conditionGroups: [
      {
        logic: 'OR',
        conditions: [
          { type: 'PROPERTY', filter: { propertyName: 'user_id', propertyType: 'string', compareType: 'EQUAL', propertyValue: 0 } },
          {
            type: 'BEHAVIOR', eventName: 'login_event', aggregator: 'DID', timeRange: ['2026-12-01', '2026-12-31'],
            filters: [{ propertyName: 'channel', propertyType: 'string', compareType: 'EQUAL', propertyValue: "x' OR 1=1 --" }],
          },
        ],
      },
      {
        logic: 'AND',
        conditions: [
          { type: 'BEHAVIOR', eventName: 'logout_event', aggregator: 'DID_NOT', timeRange: ['2026-12-10', '2026-12-20'] },
          { type: 'BEHAVIOR', eventName: 'click_event', aggregator: 'COUNT', compareType: 'GTE', compareValue: 3, timeRange: ['2026-12-01', '2026-12-15'] },
          {
            type: 'BEHAVIOR', eventName: 'pay_event', aggregator: 'SUM', metricPropertyName: 'amount', compareType: 'LT', compareValue: 99.5, timeRange: ['2026-12-01', '2026-12-20'],
            filters: [{ propertyName: 'qty', propertyType: 'number', compareType: 'RANGE', propertyValue: [1, 10] }],
          },
        ],
      },
    ],
  }
  const now = new Date('2027-01-05T00:00:00Z')
  const res = assertAllParamsBound(mod.generateRuleUserSetSql({
    rule,
    sampleRate: 0.1,
    now,
    userProperties: userPropList,
    eventProperties: eventPropList,
  }))

  assert.ok(res.sql.includes('cityHash64(user_key) % 10000 <'))
  assert.ok(Object.values(res.params).includes(1000))
  assert.ok(res.sql.includes('`$uid` NOT IN (0, 18446744073709551615)'))
  assert.ok(res.sql.includes('u.event_match_key NOT IN ('))
  assert.ok(res.sql.includes('u.event_match_key IN ('))
  assert.ok(res.sql.includes('HAVING count() >= {'))
  assert.ok(res.sql.includes('HAVING sum(toFloat64OrZero(toString(`amount`))) < {'))
  assert.ok(!res.sql.includes(' HAVING count() GTE '))
  assert.ok(res.sql.includes('WHERE ('))
  assert.ok(res.sql.includes(' OR '))
  assert.ok(res.sql.includes(') AND ('))
  assert.ok(res.sql.includes('`$web_site`'))

  const pVals = Object.values(res.params)
  for (const ev of ['login_event', 'logout_event', 'click_event', 'pay_event']) assert.ok(pVals.includes(ev), `缺少事件名参数 ${ev}`)
  assert.ok(pVals.includes('2026-12-01 00:00:00.000'))
  assert.ok(pVals.includes('2027-01-01 00:00:00.000'))
  assert.ok(pVals.includes("x' OR 1=1 --"))
  assert.ok(!res.sql.includes("x' OR 1=1 --"))
  assert.ok(pVals.includes('0'))

  const noSample = assertAllParamsBound(mod.generateRuleUserSetSql({
    rule, sampleRate: 1, now, userProperties: userPropList, eventProperties: eventPropList,
  }))
  assert.ok(!noSample.sql.includes('cityHash64'))
})

runCase('generateRuleUserSetSql 注入防护、元数据类型优先、SUM 数值限制与时间上限', () => {
  const baseCondGroup = cond => ({ conditionGroups: [{ logic: 'AND', conditions: [cond] }] })
  const now = new Date('2026-12-22T04:00:00Z') // 北京时间 2026-12-22 12:00，昨天为 2026-12-21

  const evilValRule = baseCondGroup({
    type: 'PROPERTY',
    filter: { propertyName: 'province', propertyType: 'string', compareType: 'EQUAL', propertyValue: "x' OR 1=1 --" },
  })
  const evilValRes = assertAllParamsBound(mod.generateRuleUserSetSql({ rule: evilValRule, userProperties: userPropList }))
  assert.ok(!evilValRes.sql.includes("x' OR 1=1 --"))
  assert.ok(Object.values(evilValRes.params).includes("x' OR 1=1 --"))

  const evilProp = mod.generateRuleUserSetSql({
    rule: baseCondGroup({ type: 'PROPERTY', filter: { propertyName: 'bad`name', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'a' } }),
    userProperties: userPropList,
  })
  expectSqlError(evilProp, /不存在|属性/)

  const conflictRes = mod.generateRuleUserSetSql({
    rule: baseCondGroup({ type: 'PROPERTY', filter: { propertyName: 'conflicted_prop', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'a' } }),
    userProperties: userPropList,
  })
  expectSqlError(conflictRes, /冲突/)

  const badEvFilter = mod.generateRuleUserSetSql({
    rule: baseCondGroup({
      type: 'BEHAVIOR', eventName: 'pay', aggregator: 'DID', timeRange: ['2026-12-01', '2026-12-10'],
      filters: [{ propertyName: 'not_in_meta', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'x' }],
    }),
    eventProperties: eventPropList,
  })
  expectSqlError(badEvFilter, /事件属性不存在或未启用/)

  const sumString = mod.generateRuleUserSetSql({
    rule: baseCondGroup({
      type: 'BEHAVIOR', eventName: 'pay', aggregator: 'SUM', metricPropertyName: 'channel', compareType: 'GT', compareValue: 1, timeRange: ['2026-12-01', '2026-12-10'],
    }),
    eventProperties: eventPropList,
  })
  expectSqlError(sumString, /数值/)

  const endToday = mod.generateRuleUserSetSql({
    rule: baseCondGroup({ type: 'BEHAVIOR', eventName: 'pay', aggregator: 'DID', timeRange: ['2026-12-01', '2026-12-22'] }),
    now,
    eventProperties: eventPropList,
  })
  expectSqlError(endToday, /昨日/)

  const endYesterday = mod.generateRuleUserSetSql({
    rule: baseCondGroup({ type: 'BEHAVIOR', eventName: 'pay', aggregator: 'DID', timeRange: ['2026-12-01', '2026-12-21'] }),
    now,
    eventProperties: eventPropList,
  })
  assertAllParamsBound(endYesterday)

  const pureProp = assertAllParamsBound(mod.generateRuleUserSetSql({
    rule: {
      conditionGroups: [{
        logic: 'AND',
        conditions: [
          { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'RANGE', propertyValue: [18, 30] } },
          { type: 'PROPERTY', filter: { propertyName: 'active', propertyType: 'boolean', compareType: 'EQUAL', propertyValue: true } },
        ],
      }],
    },
    userProperties: userPropList,
  }))
  assert.ok(!pureProp.sql.includes('final_event_log'))
  assert.ok(pureProp.sql.includes('u.profile_json'))
  assert.ok(pureProp.sql.includes('WHERE'))
  assert.ok(Object.values(pureProp.params).includes('18'))
  assert.ok(Object.values(pureProp.params).includes(1))

  const appPriority = assertAllParamsBound(mod.generateRuleUserSetSql({
    rule: { ...simpleRule, appId: 'rule-app', profileAsOf: '2026-12-18' },
    appId: 'query-app',
    profileAsOf: '2026-12-10',
    userProperties: userPropList,
  }))
  assert.ok(Object.values(appPriority.params).includes('rule-app'))
  assert.ok(!Object.values(appPriority.params).includes('query-app'))
  assert.ok(Object.values(appPriority.params).includes('2026-12-19 00:00:00.000'))

  const queryFallback = assertAllParamsBound(mod.generateRuleUserSetSql({
    rule: simpleRule,
    appId: 'query-app',
    profileAsOf: '2026-12-10',
    userProperties: userPropList,
  }))
  assert.ok(Object.values(queryFallback.params).includes('query-app'))
  assert.ok(Object.values(queryFallback.params).includes('2026-12-11 00:00:00.000'))
})

// ---------- 7. 分群 SQL ----------
runCase('分群成员 UserSet 与快照写入 INSERT SQL（写入不抽样）', () => {
  const memberSql = assertAllParamsBound(mod.generateSegmentMemberUserSetSql({
    segmentId: 'seg-1', snapshotId: 'snap-1', sampleRate: 0.5,
  }))
  assert.ok(memberSql.sql.includes('probe_x.user_portrait_segment_members'))
  assert.ok(memberSql.sql.includes('snapshot_id = {'))
  assert.ok(memberSql.sql.includes('segment_id = {'))
  assert.ok(memberSql.sql.includes('cityHash64(user_key) % 10000 <'))
  assert.ok(Object.values(memberSql.params).includes('seg-1'))
  assert.ok(Object.values(memberSql.params).includes('snap-1'))
  assert.ok(Object.values(memberSql.params).includes(5000))

  const insertRes = assertAllParamsBound(mod.generateSegmentMemberInsertSql({
    segmentId: 'seg-1',
    snapshotId: 'snap-2',
    rule: simpleRule,
    sampleRate: 0.1,
    userProperties: userPropList,
    maxEndDate: '2026-12-21',
  }))
  assert.ok(insertRes.sql.startsWith('INSERT INTO probe_x.user_portrait_segment_members (segment_id, snapshot_id, app_id, user_id, web_site) SELECT '))
  assert.ok(!insertRes.sql.includes('cityHash64'))
  assert.ok(!/\bWITH\b/i.test(insertRes.sql))
  assert.ok(Object.values(insertRes.params).includes('seg-1'))
  assert.ok(Object.values(insertRes.params).includes('snap-2'))

  expectSqlError(mod.generateSegmentMemberInsertSql({ segmentId: '', snapshotId: 's', rule: simpleRule, userProperties: userPropList }), /segmentId/)
  expectSqlError(mod.generateSegmentMemberUserSetSql({ segmentId: 's', snapshotId: '' }), /snapshotId/)
})

// ---------- 8. validatePortraitQueryInput ----------
function makeBaseQueryReq() {
  return {
    appId: 'app-1',
    target: { type: 'RULE', rule: simpleRule },
    comparisons: [],
    profileAsOf: '2026-12-21',
    dimensions: [{
      id: 'dim_city', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string', numericMode: 'DISCRETE', display: displayBase,
    }],
  }
}

runCase('validatePortraitQueryInput 人群数量、维度上限、交叉约束与 T+1 日期边界', () => {
  const userMeta = makeUserMeta()
  const eventMeta = makeEventMeta()
  const now = new Date('2026-12-22T04:00:00Z')

  const fiveComps = makeBaseQueryReq()
  fiveComps.comparisons = Array.from({ length: 5 }, (_, i) => ({ type: 'SEGMENT', segmentId: `seg-${i}` }))
  mod.validatePortraitQueryInput(fiveComps, userMeta, eventMeta, now)

  const sixComps = makeBaseQueryReq()
  sixComps.comparisons = Array.from({ length: 6 }, (_, i) => ({ type: 'SEGMENT', segmentId: `seg-${i}` }))
  expectError(() => mod.validatePortraitQueryInput(sixComps, userMeta, eventMeta, now), /5/)

  const manyUserProps = Array.from({ length: 15 }, (_, i) => ({ propertyName: `up_${i}`, propertyType: 'string' }))
  const richUserMeta = mod.buildUserMetaMap([...userPropList, ...manyUserProps])

  const p13 = makeBaseQueryReq()
  p13.dimensions = manyUserProps.slice(0, 13).map(p => ({
    id: `d_${p.propertyName}`, kind: 'PROPERTY', propertyName: p.propertyName, propertyType: 'string', display: displayBase,
  }))
  expectError(() => mod.validatePortraitQueryInput(p13, richUserMeta, eventMeta, now), /12/)

  const pDup = makeBaseQueryReq()
  pDup.dimensions = [
    { id: 'd1', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string', display: displayBase },
    { id: 'd2', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string', display: displayBase },
  ]
  expectError(() => mod.validatePortraitQueryInput(pDup, userMeta, eventMeta, now), /重复/)

  for (const badProp of ['user_id', 'conflicted_prop', 'missing_prop']) {
    const r = makeBaseQueryReq()
    r.dimensions = [{ id: 'd1', kind: 'PROPERTY', propertyName: badProp, propertyType: 'string', display: displayBase }]
    expectError(() => mod.validatePortraitQueryInput(r, userMeta, eventMeta, now))
  }

  const pCustomStr = makeBaseQueryReq()
  pCustomStr.dimensions = [{
    id: 'd1', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string', numericMode: 'CUSTOM', numericBuckets: [{ min: 0, max: 10 }], display: displayBase,
  }]
  expectError(() => mod.validatePortraitQueryInput(pCustomStr, userMeta, eventMeta, now), /数值/)

  const pDateBadGran = makeBaseQueryReq()
  pDateBadGran.dimensions = [{ id: 'd1', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string', dateGranularity: 'DAY', display: displayBase }]
  expectError(() => mod.validatePortraitQueryInput(pDateBadGran, userMeta, eventMeta, now), /日期/)

  const pDateOk = makeBaseQueryReq()
  pDateOk.dimensions = [{ id: 'd1', kind: 'PROPERTY', propertyName: 'registered_at', propertyType: 'date', dateGranularity: 'MONTH', display: displayBase }]
  mod.validatePortraitQueryInput(pDateOk, userMeta, eventMeta, now)

  const crossBase = () => ({
    ...makeBaseQueryReq(),
    dimensions: [{
      id: 'dc', kind: 'CROSS', crossAxisTopN: 10, display: displayBase,
      rowProperty: { propertyName: 'city', numericMode: 'DISCRETE' },
      columnProperty: { propertyName: 'gender', numericMode: 'DISCRETE' },
    }],
  })
  mod.validatePortraitQueryInput(crossBase(), userMeta, eventMeta, now)

  const cross2 = crossBase()
  cross2.dimensions = [cross2.dimensions[0], { ...cross2.dimensions[0], id: 'dc2' }]
  expectError(() => mod.validatePortraitQueryInput(cross2, userMeta, eventMeta, now), /交叉|1/)

  const crossSame = crossBase()
  crossSame.dimensions[0].columnProperty = { propertyName: 'city' }
  expectError(() => mod.validatePortraitQueryInput(crossSame, userMeta, eventMeta, now), /相同/)

  const crossTop51 = crossBase()
  crossTop51.dimensions[0].crossAxisTopN = 51
  expectError(() => mod.validatePortraitQueryInput(crossTop51, userMeta, eventMeta, now), /TopN|50/)

  const crossTop0 = crossBase()
  crossTop0.dimensions[0].crossAxisTopN = 0
  expectError(() => mod.validatePortraitQueryInput(crossTop0, userMeta, eventMeta, now), /TopN|1/)

  const crossUserId = crossBase()
  crossUserId.dimensions[0].rowProperty = { propertyName: 'user_id' }
  expectError(() => mod.validatePortraitQueryInput(crossUserId, userMeta, eventMeta, now), /user_id/)

  const bBase = (mode, extra = {}) => ({
    ...makeBaseQueryReq(),
    dimensions: [{
      id: 'db', kind: 'BEHAVIOR', behaviorMode: mode, eventName: 'pay', timeRange: ['2026-12-01', '2026-12-21'], display: displayBase, ...extra,
    }],
  })
  const b7 = bBase('EVENT_PROPERTY', { propertyName: 'channel', valueMode: 'REACH' })
  b7.dimensions = Array.from({ length: 7 }, (_, i) => ({ ...b7.dimensions[0], id: `db_${i}` }))
  expectError(() => mod.validatePortraitQueryInput(b7, userMeta, eventMeta, now), /6/)

  const bToday = bBase('EVENT_PROPERTY', { propertyName: 'channel', valueMode: 'REACH' })
  bToday.dimensions[0].timeRange = ['2026-12-01', '2026-12-22']
  expectError(() => mod.validatePortraitQueryInput(bToday, userMeta, eventMeta, now), /昨日/)

  for (const valueMode of ['REACH', 'FIRST', 'LAST']) {
    mod.validatePortraitQueryInput(bBase('EVENT_PROPERTY', { propertyName: 'channel', valueMode }), userMeta, eventMeta, now)
  }
  expectError(() => mod.validatePortraitQueryInput(bBase('EVENT_PROPERTY', { propertyName: 'channel', valueMode: 'SUM' }), userMeta, eventMeta, now), /valueMode|取值/)
  expectError(() => mod.validatePortraitQueryInput(bBase('EVENT_PROPERTY', { propertyName: 'missing_ev_prop', valueMode: 'FIRST' }), userMeta, eventMeta, now), /事件属性/)

  mod.validatePortraitQueryInput(bBase('BEHAVIOR_METRIC', { metric: 'SUM', metricPropertyName: 'amount', numericMode: 'CUSTOM', numericBuckets: [{ min: 0, max: 100 }] }), userMeta, eventMeta, now)
  expectError(() => mod.validatePortraitQueryInput(bBase('BEHAVIOR_METRIC', { metric: 'SUM', metricPropertyName: 'channel', numericMode: 'DEFAULT' }), userMeta, eventMeta, now), /数值/)
  expectError(() => mod.validatePortraitQueryInput(bBase('BEHAVIOR_METRIC', { metric: 'AVG', numericMode: 'DEFAULT' }), userMeta, eventMeta, now), /COUNT|SUM/)
  expectError(() => mod.validatePortraitQueryInput(bBase('OTHER_MODE'), userMeta, eventMeta, now), /behaviorMode|行为/)

  expectError(() => mod.validatePortraitQueryInput({ ...makeBaseQueryReq(), target: { type: 'ALL' } }, userMeta, eventMeta, now))
  expectError(() => mod.validatePortraitQueryInput({ ...makeBaseQueryReq(), comparisons: [{ type: 'ALL' }] }, userMeta, eventMeta, now))
  expectError(() => mod.validatePortraitQueryInput({ ...makeBaseQueryReq(), comparisons: [{ type: 'ALL' }, { type: 'SEGMENT', segmentId: 'seg-1' }] }, userMeta, eventMeta, now))
  expectError(() => mod.validatePortraitQueryInput({ ...makeBaseQueryReq(), target: { type: 'SEGMENT', segmentId: '' } }, userMeta, eventMeta, now), /segmentId/)
  mod.validatePortraitQueryInput({ ...makeBaseQueryReq(), target: { type: 'SEGMENT', segmentId: 'seg-ok' } }, userMeta, eventMeta, now)

  expectError(() => mod.validatePortraitQueryInput({ ...makeBaseQueryReq(), dimensions: [] }, userMeta, eventMeta, now), /请至少添加 1 个画像信息/)
  const dupId = makeBaseQueryReq()
  dupId.dimensions = [...dupId.dimensions, { ...dupId.dimensions[0], propertyName: 'province' }]
  expectError(() => mod.validatePortraitQueryInput(dupId, userMeta, eventMeta, now), /id.*重复|重复.*id/)

  expectError(() => mod.validatePortraitQueryInput({ ...makeBaseQueryReq(), sampleRate: 0 }, userMeta, eventMeta, now), /抽样/)
  expectError(() => mod.validatePortraitQueryInput({ ...makeBaseQueryReq(), profileAsOf: '2026-02-30' }, userMeta, eventMeta, now), /日期|profileAsOf/)

  mod.validatePortraitQueryInput({ ...makeBaseQueryReq(), enableTgi: true, tgiBaseline: { type: 'ALL' } }, userMeta, eventMeta, now)
  mod.validatePortraitQueryInput({ ...makeBaseQueryReq(), enableTgi: true, tgiBaseline: { type: 'RULE', rule: simpleRule } }, userMeta, eventMeta, now)
  expectError(() => mod.validatePortraitQueryInput({ ...makeBaseQueryReq(), enableTgi: true, tgiBaseline: { type: 'OTHER' } }, userMeta, eventMeta, now), /基准/)
})

// ---------- 9. 维度 SQL 生成 ----------
function buildSharedSources(session, userMeta, eventMeta) {
  const targetRule = {
    conditionGroups: [{
      logic: 'AND',
      conditions: [{ type: 'PROPERTY', filter: { propertyName: 'city', propertyType: 'string', compareType: 'EQUAL', propertyValue: '上海' } }],
    }],
    appId: 'app-1',
  }
  const compRule = {
    conditionGroups: [{
      logic: 'AND',
      conditions: [{ type: 'BEHAVIOR', eventName: 'purchase_ev', aggregator: 'DID', timeRange: ['2026-12-01', '2026-12-20'] }],
    }],
  }
  const targetUserSetSql = mod.buildRuleUserSetSubquery({ rule: targetRule, maxEndDate: '2026-12-21' }, userMeta, eventMeta, session)
  const compUserSetSql = mod.buildRuleUserSetSubquery({ rule: compRule, maxEndDate: '2026-12-21' }, userMeta, eventMeta, session)
  return {
    targetUserSetSql,
    sources: [
      { crowdId: 'crowd_target', userSetSql: targetUserSetSql },
      { crowdId: 'crowd_comp', userSetSql: compUserSetSql },
    ],
  }
}

runCase('PROPERTY 维度分布 SQL：CUSTOM 桶 label 参数化、DEFAULT 分桶检查与共享 session 参数隔离', () => {
  const userMeta = makeUserMeta()
  const eventMeta = makeEventMeta()
  const session = mod.createSqlSession()
  const { sources } = buildSharedSources(session, userMeta, eventMeta)

  // 同一 session 中构造一个不会进入最终 sources 的旁路子查询，其参数不应混入结果 params
  mod.buildRuleUserSetSubquery({
    rule: { conditionGroups: [{ logic: 'AND', conditions: [{ type: 'PROPERTY', filter: { propertyName: 'province', propertyType: 'string', compareType: 'EQUAL', propertyValue: '未使用省份_西藏' } }] }] },
    maxEndDate: '2026-12-21',
  }, userMeta, eventMeta, session)

  const evilLabel = "自定义区间A' -- DROP"
  const customDim = {
    id: 'd_age', kind: 'PROPERTY', propertyName: 'age', propertyType: 'number', numericMode: 'CUSTOM',
    numericBuckets: [{ min: null, max: 18, label: '未成年' }, { min: 18, max: 60, label: evilLabel }, { min: 60, max: null, label: '老年' }],
    display: displayBase,
  }
  const ctx = { sources, userMeta, eventMeta, session, appId: 'app-1', defaultProfileAsOf: '2026-12-21', maxEndDate: '2026-12-21' }
  const customRes = assertAllParamsBound(mod.generateDimensionDistributionSql(customDim, ctx))
  assert.ok(customRes.sql.includes('bucket_key'))
  assert.ok(customRes.sql.includes('bucket_label'))
  assert.ok(customRes.sql.includes('cnt'))
  assert.ok(customRes.sql.includes('crowd_id'))
  assert.ok(customRes.sql.includes('GROUP BY crowd_id, bucket_key, bucket_label'))
  assert.ok(customRes.sql.includes('LEFT JOIN'))
  assert.ok(!customRes.sql.includes('LIMIT'))
  assert.ok(!customRes.sql.includes(evilLabel))
  assert.ok(Object.values(customRes.params).includes(evilLabel))
  assert.ok(Object.values(customRes.params).includes('未成年'))
  assert.ok(Object.values(customRes.params).includes('上海'), '应包含 userSetSql 内部共享 session 的过滤参数')
  assert.ok(Object.values(customRes.params).includes('purchase_ev'), '应包含对比人群 userSetSql 的事件参数')
  assert.ok(!Object.values(customRes.params).includes('未使用省份_西藏'), 'session 中未引用的旁路参数必须被 pickUsedParams 剔除')
  assert.ok(Object.values(customRes.params).includes('crowd_target') && Object.values(customRes.params).includes('crowd_comp'))

  const defaultDim = { ...customDim, numericMode: 'DEFAULT', numericBuckets: undefined }
  const missDef = mod.generateDimensionDistributionSql(defaultDim, ctx)
  expectSqlError(missDef, /数值默认区间尚未完成分桶计算/)
  const okDef = assertAllParamsBound(mod.generateDimensionDistributionSql(defaultDim, {
    ...ctx,
    resolvedNumericBuckets: { d_age: [{ min: null, max: 18 }, { min: 18, max: null }] },
  }))
  assert.ok(okDef.sql.includes("'r_0'"))
})

runCase('分位数预查询 SQL：CROSS 固定槽位 q0/q1 别名与 BEHAVIOR_METRIC 正值分位数', () => {
  const userMeta = makeUserMeta()
  const eventMeta = makeEventMeta()
  const session = mod.createSqlSession()
  const { targetUserSetSql } = buildSharedSources(session, userMeta, eventMeta)
  const opts = { appId: 'app-1', defaultProfileAsOf: '2026-12-21', userMeta, eventMeta, session, maxEndDate: '2026-12-21' }

  const stringPropDim = { id: 'p_city', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string', numericMode: 'DISCRETE', display: displayBase }
  assert.equal(mod.generateDimensionQuantilePrequerySql(stringPropDim, targetUserSetSql, opts), null)

  const crossColOnlyDefault = {
    id: 'c1', kind: 'CROSS', display: displayBase,
    rowProperty: { propertyName: 'city', numericMode: 'DISCRETE' },
    columnProperty: { propertyName: 'age', numericMode: 'DEFAULT' },
  }
  const colOnlyRes = assertAllParamsBound(mod.generateDimensionQuantilePrequerySql(crossColOnlyDefault, targetUserSetSql, opts))
  assert.ok(/\bq1\b/.test(colOnlyRes.sql), `应包含 q1: ${colOnlyRes.sql}`)
  assert.ok(!/\bq0\b/.test(colOnlyRes.sql), `不应包含 q0: ${colOnlyRes.sql}`)
  assert.ok(colOnlyRes.sql.includes('quantiles('))

  const crossBothDefault = {
    id: 'c2', kind: 'CROSS', display: displayBase,
    rowProperty: { propertyName: 'age', numericMode: 'DEFAULT' },
    columnProperty: { propertyName: 'score', numericMode: 'DEFAULT' },
  }
  const bothRes = assertAllParamsBound(mod.generateDimensionQuantilePrequerySql(crossBothDefault, targetUserSetSql, opts))
  assert.ok(/\bq0\b/.test(bothRes.sql) && /\bq1\b/.test(bothRes.sql))

  const crossNoneDefault = {
    id: 'c3', kind: 'CROSS', display: displayBase,
    rowProperty: { propertyName: 'age', numericMode: 'CUSTOM', numericBuckets: [{ min: 0, max: 10 }] },
    columnProperty: { propertyName: 'city', numericMode: 'DISCRETE' },
  }
  assert.equal(mod.generateDimensionQuantilePrequerySql(crossNoneDefault, targetUserSetSql, opts), null)

  const bmCount = {
    id: 'bm_c', kind: 'BEHAVIOR', behaviorMode: 'BEHAVIOR_METRIC', eventName: 'purchase_ev', metric: 'COUNT', numericMode: 'DEFAULT',
    timeRange: ['2026-12-01', '2026-12-20'], display: displayBase,
  }
  const bmCountRes = assertAllParamsBound(mod.generateDimensionQuantilePrequerySql(bmCount, targetUserSetSql, opts))
  assert.ok(bmCountRes.sql.includes('quantilesIf(0.2, 0.4, 0.6, 0.8)'))
  assert.ok(bmCountRes.sql.includes('metric_value > 0'))
  assert.ok(bmCountRes.sql.includes('coalesce('))
  assert.ok(bmCountRes.sql.includes('AS q0'))

  const bmSum = {
    ...bmCount, id: 'bm_s', metric: 'SUM', metricPropertyName: 'amount',
  }
  const bmSumRes = assertAllParamsBound(mod.generateDimensionQuantilePrequerySql(bmSum, targetUserSetSql, opts))
  assert.ok(bmSumRes.sql.includes('quantiles('))
  assert.ok(bmSumRes.sql.includes('sum(toFloat64OrZero(toString(`amount`)))'))
})

runCase('CROSS Top 预查询与主分布 SQL：Top 映射、参数化轴 key 与无 LIMIT 主聚合', () => {
  const userMeta = makeUserMeta()
  const eventMeta = makeEventMeta()
  const session = mod.createSqlSession()
  const { targetUserSetSql, sources } = buildSharedSources(session, userMeta, eventMeta)

  const crossDim = {
    id: 'd_cross', kind: 'CROSS', crossAxisTopN: 10, display: displayBase,
    rowProperty: { propertyName: 'age', numericMode: 'DEFAULT' },
    columnProperty: { propertyName: 'city', numericMode: 'DISCRETE' },
  }
  const resolvedRowBuckets = [{ min: null, max: 18, label: '少年' }, { min: 18, max: null, label: '成年' }]
  const topOpts = {
    appId: 'app-1', defaultProfileAsOf: '2026-12-21', userMeta, session, resolvedNumericBuckets: { 'd_cross:row': resolvedRowBuckets },
  }
  const topRes = assertAllParamsBound(mod.generateDimensionCrossTopPrequerySql(crossDim, targetUserSetSql, topOpts))
  assert.ok(topRes.sql.includes("'row' AS axis") && topRes.sql.includes("'column' AS axis"))
  assert.ok(topRes.sql.includes('UNION ALL'))
  assert.ok(topRes.sql.includes('LIMIT 10'))
  assert.ok(!topRes.sql.includes('LIMIT 15'))
  assert.ok(topRes.sql.includes('__unknown__') && topRes.sql.includes('__other__'))

  const topMiss = mod.generateDimensionCrossTopPrequerySql(crossDim, targetUserSetSql, { userMeta, session })
  expectSqlError(topMiss, /交叉数值默认区间尚未完成分桶计算/)
  expectSqlError(mod.generateDimensionCrossTopPrequerySql({ ...crossDim, kind: 'PROPERTY' }, targetUserSetSql, topOpts))

  const baseCtx = {
    sources, userMeta, eventMeta, session, appId: 'app-1', defaultProfileAsOf: '2026-12-21',
    resolvedNumericBuckets: { 'd_cross:row': resolvedRowBuckets },
  }
  const noAxes = mod.generateDimensionDistributionSql(crossDim, baseCtx)
  expectSqlError(noAxes, /交叉分布 Top 轴取值尚未计算/)

  const crossSqlRes = assertAllParamsBound(mod.generateDimensionDistributionSql(crossDim, {
    ...baseCtx,
    resolvedCrossAxes: {
      d_cross: { rowKeys: ['r_0', 'r_1', '__unknown__', '__other__', 'r_inj'], columnKeys: ['s_北京', 's_上海'] },
    },
  }))
  assert.ok(crossSqlRes.sql.includes("'__other__'"))
  assert.ok(crossSqlRes.sql.includes('GROUP BY crowd_id, row_key, row_label, col_key, col_label'))
  assert.ok(!crossSqlRes.sql.includes('LIMIT'), `主聚合 SQL 不应有 LIMIT: ${crossSqlRes.sql}`)
  assert.ok(!crossSqlRes.sql.includes('s_北京'))
  assert.ok(Object.values(crossSqlRes.params).includes('s_北京'))
  assert.ok(Object.values(crossSqlRes.params).includes('s_上海'))
  assert.ok(Object.values(crossSqlRes.params).includes('r_inj'))
  assert.ok(Object.values(crossSqlRes.params).includes('少年'), '应包含内层分桶 label 参数')

  const topRowParams = Object.entries(crossSqlRes.params).filter(([k]) => k.startsWith('toprk')).map(([, v]) => v)
  assert.deepEqual(topRowParams.sort(), ['r_0', 'r_1', 'r_inj'].sort())

  const emptyAxesRes = assertAllParamsBound(mod.generateDimensionDistributionSql(crossDim, {
    ...baseCtx,
    resolvedCrossAxes: { d_cross: { rowKeys: [], columnKeys: [] } },
  }))
  assert.ok(emptyAxesRes.sql.includes('0 = 1'))
})

runCase('BEHAVIOR 分布 SQL：METRIC COUNT/SUM、EVENT_PROPERTY FIRST/LAST/REACH 与 TGI 基准人群参数化', () => {
  const userMeta = makeUserMeta()
  const eventMeta = makeEventMeta()
  const session = mod.createSqlSession()
  const { sources } = buildSharedSources(session, userMeta, eventMeta)
  const baseCtx = { sources, userMeta, eventMeta, session, appId: 'app-1', defaultProfileAsOf: '2026-12-21', maxEndDate: '2026-12-21' }

  const bmCount = {
    id: 'bm_cnt', kind: 'BEHAVIOR', behaviorMode: 'BEHAVIOR_METRIC', eventName: 'purchase_ev', metric: 'COUNT', numericMode: 'DISCRETE',
    timeRange: ['2026-12-01', '2026-12-20'], display: displayBase,
  }
  const bmCountRes = assertAllParamsBound(mod.generateDimensionDistributionSql(bmCount, baseCtx))
  assert.ok(bmCountRes.sql.includes('coalesce(') && bmCountRes.sql.includes('LEFT JOIN'))
  assert.ok(bmCountRes.sql.includes('count()'))

  const bmDefaultMiss = mod.generateDimensionDistributionSql({ ...bmCount, numericMode: 'DEFAULT' }, baseCtx)
  expectSqlError(bmDefaultMiss, /数值默认区间/)
  assertAllParamsBound(mod.generateDimensionDistributionSql({ ...bmCount, numericMode: 'DEFAULT' }, {
    ...baseCtx, resolvedNumericBuckets: { bm_cnt: [{ min: null, max: 1, label: '0' }, { min: 1, max: null, label: '≥ 1' }] },
  }))

  const epBase = {
    id: 'ep_1', kind: 'BEHAVIOR', behaviorMode: 'EVENT_PROPERTY', eventName: 'purchase_ev', propertyName: 'channel', valueMode: 'FIRST',
    timeRange: ['2026-12-01', '2026-12-20'], filters: [{ propertyName: 'is_new', propertyType: 'boolean', compareType: 'EQUAL', propertyValue: true }],
    display: displayBase,
  }
  const firstRes = assertAllParamsBound(mod.generateDimensionDistributionSql(epBase, baseCtx))
  assert.ok(firstRes.sql.includes('argMin('))
  assert.ok(firstRes.sql.includes('tuple(`$service_time`, `$event_id`)'))
  assert.ok(firstRes.sql.includes('crowd_triggered'))
  assert.ok(firstRes.sql.includes('sum(cnt) OVER (PARTITION BY crowd_id)'))
  assert.ok(firstRes.sql.includes('INNER JOIN'))

  const lastRes = assertAllParamsBound(mod.generateDimensionDistributionSql({ ...epBase, valueMode: 'LAST' }, baseCtx))
  assert.ok(lastRes.sql.includes('argMax(') && lastRes.sql.includes('crowd_triggered'))

  const reachRes = assertAllParamsBound(mod.generateDimensionDistributionSql({ ...epBase, valueMode: 'REACH' }, baseCtx))
  assert.ok(reachRes.sql.includes('SELECT DISTINCT'))
  assert.ok(!reachRes.sql.includes('crowd_triggered'))

  const dateEpRes = assertAllParamsBound(mod.generateDimensionDistributionSql({ ...epBase, propertyName: 'pay_date' }, baseCtx))
  assert.ok(dateEpRes.sql.includes('argMin('))

  const tgiRes = assertAllParamsBound(mod.generateDimensionDistributionSql(bmCount, {
    ...baseCtx,
    baselineSource: { crowdId: mod.PORTRAIT_BASELINE_CROWD_ID, userSetSql: sources[0].userSetSql },
  }))
  assert.ok(Object.values(tgiRes.params).includes(mod.PORTRAIT_BASELINE_CROWD_ID))
  assert.ok(tgiRes.sql.includes('AS crowd_id'))

  const badBaseline = mod.generateDimensionDistributionSql(bmCount, {
    ...baseCtx,
    baselineSource: { crowdId: 'wrong_id', userSetSql: sources[0].userSetSql },
  })
  expectSqlError(badBaseline)
})

function extractInnerJoinEventSubquery(sql) {
  const startMarker = 'INNER JOIN ('
  const endMarker = ') AS ev ON cu.event_match_key = ev.event_match_key'
  const start = sql.indexOf(startMarker)
  assert.ok(start >= 0, `SQL 缺少 INNER JOIN 事件子查询: ${sql}`)
  const end = sql.indexOf(endMarker, start)
  assert.ok(end > start, `未找到事件子查询结束边界 ${endMarker}: ${sql}`)
  return sql.slice(start + startMarker.length, end)
}

runCase('EVENT_PROPERTY REACH 保留单用户多桶归属（事件子查询不 GROUP BY 折叠，与 FIRST 结构分离）', () => {
  const userMeta = makeUserMeta()
  const eventMeta = makeEventMeta()
  const session = mod.createSqlSession()
  const { sources } = buildSharedSources(session, userMeta, eventMeta)
  const baseCtx = { sources, userMeta, eventMeta, session, appId: 'app-1', defaultProfileAsOf: '2026-12-21', maxEndDate: '2026-12-21' }

  const epBase = {
    id: 'ep_reach_check', kind: 'BEHAVIOR', behaviorMode: 'EVENT_PROPERTY', eventName: 'buy', propertyName: 'channel', valueMode: 'REACH',
    timeRange: ['2026-12-01', '2026-12-20'], display: displayBase,
  }
  const reachRes = assertAllParamsBound(mod.generateDimensionDistributionSql(epBase, baseCtx))
  const firstRes = assertAllParamsBound(mod.generateDimensionDistributionSql({ ...epBase, id: 'ep_first_check', valueMode: 'FIRST' }, baseCtx))

  const reachEvSub = extractInnerJoinEventSubquery(reachRes.sql)
  const firstEvSub = extractInnerJoinEventSubquery(firstRes.sql)
  const eventKeyExpr = "concat(`$web_site`, '|', toString(`$uid`))"

  assert.ok(!reachEvSub.includes('GROUP BY'), `REACH 事件子查询不得 GROUP BY event_match_key 折叠属性值: ${reachEvSub}`)
  assert.ok(!reachEvSub.includes('argMin(') && !reachEvSub.includes('argMax('), `REACH 事件子查询不得使用 argMin/argMax: ${reachEvSub}`)
  assert.ok(
    reachEvSub.startsWith(`SELECT ${eventKeyExpr} AS event_match_key, \`channel\` AS prop_value FROM \`probe_x\`.\`final_event_log\` WHERE `),
    `REACH 事件子查询应直接输出每行事件属性值: ${reachEvSub}`,
  )
  assert.ok(reachRes.sql.includes('SELECT DISTINCT crowd_id, bucket_key, bucket_label, user_key FROM ('), 'REACH 必须在分桶后按 (crowd_id, bucket_key, bucket_label, user_key) 去重')
  assert.ok(reachRes.sql.endsWith('GROUP BY crowd_id, bucket_key, bucket_label'), 'REACH 最外层必须按 crowd_id, bucket_key, bucket_label 聚合并 count()')
  assert.ok(reachRes.sql.includes('count() AS cnt'), 'REACH 输出列必须含 count() AS cnt')

  assert.ok(firstEvSub.includes('argMin(`channel`, tuple(`$service_time`, `$event_id`)) AS prop_value'), `FIRST 必须保留 argMin 首值聚合: ${firstEvSub}`)
  assert.ok(firstEvSub.includes(`GROUP BY ${eventKeyExpr}`), `FIRST 必须按 event_match_key GROUP BY: ${firstEvSub}`)
  assert.notEqual(reachEvSub, firstEvSub, 'REACH 与 FIRST 的事件子查询结构必须不同')
  assert.ok(!reachRes.sql.includes('crowd_triggered'), 'REACH 不应输出 crowd_triggered')
})

// ---------- 10. assembleDimensionResult ----------
runCase('computeRatio 与 computeTgi 边界（除零、NaN、Infinity 保护）', () => {
  assert.equal(mod.computeRatio(50, 200), 0.25)
  assert.equal(mod.computeRatio(10, 0), 0)
  assert.equal(mod.computeRatio(10, -5), 0)
  assert.equal(mod.computeRatio(10, Infinity), 0)
  assert.equal(mod.computeTgi(0.3, 0.2), 150)
  assert.equal(mod.computeTgi(0, 0.2), 0)
  assert.equal(mod.computeTgi(0.5, 0), null)
  assert.equal(mod.computeTgi(0.5, undefined), null)
  assert.equal(mod.computeTgi(0.5, null), null)
  assert.equal(mod.computeTgi(NaN, 0.2), null)
  assert.equal(mod.computeTgi(0.5, NaN), null)
  assert.ok(Number.isFinite(mod.computeTgi(100, 1e-300)) || mod.computeTgi(100, 1e-300) === null)
})

runCase('assembleDimensionResult PROPERTY：缺桶补 0、字符串 count 转换、ratio 和与 TGI 精确值', () => {
  const dimension = { id: 'd1', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string', display: displayBase }
  const sources = [
    { crowdId: 'A', name: '人群A', role: 'TARGET', sampledUsers: 100, totalUsers: 120 },
    { crowdId: 'B', name: '人群B', role: 'COMPARISON', sampledUsers: 50, totalUsers: 60 },
  ]
  const rows = [
    { crowd_id: 'A', bucket_key: 's_a', bucket_label: 'alpha', cnt: '30' },
    { crowd_id: 'A', bucket_key: 's_b', bucket_label: 'beta', cnt: '50' },
    { crowd_id: 'A', bucket_key: '__unknown__', bucket_label: '未知', cnt: '20' },
    { crowd_id: 'B', bucket_key: 's_a', bucket_label: 'alpha', cnt: '10' },
  ]
  const res = mod.assembleDimensionResult({ dimension, rows, sources, enableTgi: false })
  assert.equal(res.dimensionId, 'd1')
  assert.equal(res.kind, 'PROPERTY')
  assert.equal(res.title, 'city')
  assert.deepEqual(res.buckets.map(b => [b.key, b.kind, b.sortOrder]), [['s_a', 'VALUE', 0], ['s_b', 'VALUE', 1], ['__unknown__', 'UNKNOWN', 2]])
  assert.equal(res.buckets[2].label, '未知')
  assert.equal(res.bucketsTruncated, false)
  assert.equal(res.ratioBaseLabel, '占该人群总人数')
  assert.equal(res.ratiosMayExceedTotal, false)
  assert.equal(res.baselineSummary, undefined)
  assert.equal(res.series.length, 2)
  assert.deepEqual(res.series[1].values['s_b'], { count: 0, ratio: 0, tgi: null })
  assert.deepEqual(res.series[1].values.s_a, { count: 10, ratio: 0.2, tgi: null })
  assert.deepEqual(res.series[0].values.s_a, { count: 30, ratio: 0.3, tgi: null })
  const ratioSum = Object.values(res.series[0].values).reduce((acc, v) => acc + v.ratio, 0)
  assert.ok(Math.abs(ratioSum - 1) < 1e-12)
  for (const v of Object.values(res.series[0].values)) {
    assert.equal(typeof v.count, 'number')
    assert.equal(typeof v.ratio, 'number')
    assert.ok(!Number.isNaN(v.ratio))
  }

  const tgiRows = [
    ...rows,
    { crowd_id: 'A', bucket_key: 's_c', bucket_label: 'gamma', cnt: 0 },
    { crowd_id: 'B', bucket_key: 's_c', bucket_label: 'gamma', cnt: 5 },
    { crowd_id: mod.PORTRAIT_BASELINE_CROWD_ID, bucket_key: 's_a', bucket_label: 'alpha', cnt: '40' },
    { crowd_id: mod.PORTRAIT_BASELINE_CROWD_ID, bucket_key: 's_b', bucket_label: 'beta', cnt: '0' },
    { crowd_id: mod.PORTRAIT_BASELINE_CROWD_ID, bucket_key: 's_c', bucket_label: 'gamma', cnt: '20' },
  ]
  // s_c 的 A 行 cnt=0 不会单独使 A 的 s_c count 变成非 0，但 B 与 baseline 的 s_c 会让 s_c 成为候选桶
  const tgiRes = mod.assembleDimensionResult({
    dimension, rows: tgiRows, sources,
    baselineSource: { name: '基准', sampledUsers: 200, totalUsers: 200 },
    enableTgi: true,
  })
  assert.ok(tgiRes.baselineSummary)
  assert.equal(tgiRes.baselineSummary.denominator, 200)
  assert.equal(tgiRes.baselineSummary.lowSample, false)
  assert.equal(tgiRes.baselineSummary.values.s_a.ratio, 0.2)
  assert.equal(tgiRes.baselineSummary.values.s_a.tgi, null)
  assert.equal(tgiRes.series[0].values.s_a.tgi, 150)
  assert.equal(tgiRes.series[0].values.s_b.tgi, null)
  assert.equal(tgiRes.series[0].values.s_c.count, 0)
  assert.equal(tgiRes.series[0].values.s_c.tgi, 0)
  assert.equal(tgiRes.series.length, 2)

  const lowSampleBase = mod.assembleDimensionResult({
    dimension, rows, sources,
    baselineSource: { name: '基准', sampledUsers: 20, totalUsers: 20 },
    enableTgi: true,
  })
  assert.equal(lowSampleBase.baselineSummary.lowSample, true)
})

runCase('assembleDimensionResult BEHAVIOR_METRIC 与 FIRST/LAST/REACH 分母及 crowdRatio', () => {
  const bmDim = {
    id: 'bm', kind: 'BEHAVIOR', behaviorMode: 'BEHAVIOR_METRIC', metric: 'COUNT', numericMode: 'DISCRETE', eventName: 'buy',
    timeRange: ['2026-12-01', '2026-12-20'], display: displayBase,
  }
  const bmRes = mod.assembleDimensionResult({
    dimension: bmDim,
    rows: [
      { crowd_id: 'A', bucket_key: 'n_1', bucket_label: '1', cnt: '20' },
      { crowd_id: 'A', bucket_key: 'n_0', bucket_label: '0', cnt: '80' },
    ],
    sources: [{ crowdId: 'A', name: 'A', role: 'TARGET', sampledUsers: 100, totalUsers: 100 }],
    enableTgi: false,
  })
  assert.equal(bmRes.ratioBaseLabel, '占该人群总人数（未触发用户按 0 计入）')
  assert.deepEqual(bmRes.buckets.map(b => b.key), ['n_0', 'n_1'])
  assert.equal(bmRes.series[0].denominator, 100)
  assert.equal(bmRes.series[0].values.n_0.ratio, 0.8)
  assert.equal(bmRes.series[0].values.n_1.ratio, 0.2)

  const firstDim = {
    id: 'ep', kind: 'BEHAVIOR', behaviorMode: 'EVENT_PROPERTY', propertyName: 'sku', valueMode: 'FIRST', eventName: 'buy',
    timeRange: ['2026-12-01', '2026-12-20'], display: displayBase,
  }
  const epRows = [
    { crowd_id: 'A', bucket_key: 's_y', bucket_label: 'Y', cnt: '15', crowd_triggered: '40' },
    { crowd_id: 'A', bucket_key: 's_x', bucket_label: 'X', cnt: '25', crowd_triggered: '40' },
    { crowd_id: mod.PORTRAIT_BASELINE_CROWD_ID, bucket_key: 's_x', bucket_label: 'X', cnt: '40', crowd_triggered: '80' },
  ]
  const epSources = [
    { crowdId: 'A', name: 'A', role: 'TARGET', sampledUsers: 100, totalUsers: 100 },
    { crowdId: 'B', name: 'B', role: 'COMPARISON', sampledUsers: 50, totalUsers: 50 },
  ]
  const epRes = mod.assembleDimensionResult({
    dimension: firstDim, rows: epRows, sources: epSources,
    baselineSource: { name: 'base', sampledUsers: 200, totalUsers: 200 }, enableTgi: true,
  })
  assert.equal(epRes.ratioBaseLabel, '占该人群触发该事件的用户数')
  assert.equal(epRes.ratiosMayExceedTotal, false)
  const sA = epRes.series[0]
  assert.equal(sA.triggeredUsers, 40)
  assert.equal(sA.denominator, 40)
  assert.equal(sA.values.s_x.count, 25)
  assert.equal(sA.values.s_x.ratio, 0.625)
  assert.equal(sA.values.s_x.crowdRatio, 0.25)
  assert.equal(sA.values.s_x.tgi, 125)
  assert.equal(sA.values.s_y.ratio, 0.375)
  assert.equal(sA.values.s_y.crowdRatio, 0.15)

  const sB = epRes.series[1]
  assert.equal(sB.triggeredUsers, 0)
  assert.equal(sB.denominator, 0)
  assert.equal(sB.values.s_x.ratio, 0)
  assert.equal(sB.values.s_x.tgi, null)
  assert.equal(epRes.baselineSummary.denominator, 80)
  assert.equal(epRes.baselineSummary.values.s_x.ratio, 0.5)
  assert.equal(epRes.baselineSummary.values.s_x.crowdRatio, 0.2)

  const lastRes = mod.assembleDimensionResult({ ...firstDim, dimension: { ...firstDim, valueMode: 'LAST' }, rows: epRows, sources: epSources, enableTgi: false })
  assert.equal(lastRes.series[0].denominator, 40)

  const reachDim = { ...firstDim, valueMode: 'REACH' }
  const reachRes = mod.assembleDimensionResult({
    dimension: reachDim,
    rows: [
      { crowd_id: 'A', bucket_key: 's_a', bucket_label: 'a', cnt: '60' },
      { crowd_id: 'A', bucket_key: 's_b', bucket_label: 'b', cnt: '50' },
    ],
    sources: [{ crowdId: 'A', name: 'A', role: 'TARGET', sampledUsers: 100, totalUsers: 100 }],
    enableTgi: false,
  })
  assert.equal(reachRes.ratiosMayExceedTotal, true)
  assert.equal(reachRes.ratioBaseLabel, '占该人群总人数（同一用户可属于多个分组，各组占比之和可能超过100%）')
  assert.equal(reachRes.series[0].denominator, 100)
  assert.equal('triggeredUsers' in reachRes.series[0], false)
  assert.equal(reachRes.series[0].values.s_a.ratio, 0.6)
  assert.equal(reachRes.series[0].values.s_b.ratio, 0.5)
})

runCase('assembleDimensionResult Top100 截断、0 计数离散桶隐藏与规范排序', () => {
  const dim = { id: 'd', kind: 'PROPERTY', propertyName: 'p', propertyType: 'string', display: displayBase }
  const sources = [{ crowdId: 'A', name: 'A', role: 'TARGET', sampledUsers: 10000, totalUsers: 10000 }]

  const manyRows = Array.from({ length: 130 }, (_, i) => ({
    crowd_id: 'A', bucket_key: `s_${i}`, bucket_label: `L_${String(i).padStart(3, '0')}`, cnt: i + 1,
  }))
  manyRows.push({ crowd_id: 'A', bucket_key: 's_all_zero', bucket_label: '零值桶', cnt: 0 })
  const topRes = mod.assembleDimensionResult({ dimension: dim, rows: manyRows, sources, enableTgi: false })
  assert.equal(topRes.buckets.length, 100)
  assert.equal(topRes.bucketsTruncated, true)
  assert.ok(!topRes.buckets.some(b => b.key === 's_all_zero'))
  assert.ok(!topRes.buckets.some(b => b.key === 's_0'), 'count 最小的桶应被 Top100 截断丢弃')
  assert.ok(topRes.buckets.some(b => b.key === 's_129'))
  assert.deepEqual(topRes.buckets.map(b => b.sortOrder), Array.from({ length: 100 }, (_, i) => i))

  const rRows = Array.from({ length: 105 }, (_, i) => ({
    crowd_id: 'A', bucket_key: `k_${i}`, bucket_label: `K_${String(i).padStart(3, '0')}`, cnt: 50,
  }))
  rRows.push({ crowd_id: 'A', bucket_key: 'r_1', bucket_label: '区间1', cnt: 0 })
  rRows.push({ crowd_id: 'A', bucket_key: 'r_0', bucket_label: '区间0', cnt: 0 })
  const rRes = mod.assembleDimensionResult({ dimension: dim, rows: rRows, sources, enableTgi: false })
  assert.equal(rRes.buckets.length, 100)
  assert.equal(rRes.bucketsTruncated, true)
  assert.deepEqual(rRes.buckets.slice(0, 2).map(b => [b.key, b.kind, b.sortOrder]), [['r_0', 'RANGE', 0], ['r_1', 'RANGE', 1]])

  const orderDimRows = [
    { crowd_id: 'A', bucket_key: '__unknown__', bucket_label: '未知', cnt: 5 },
    { crowd_id: 'A', bucket_key: '__other__', bucket_label: '其他', cnt: 5 },
    { crowd_id: 'A', bucket_key: 's_b', bucket_label: 'b', cnt: 5 },
    { crowd_id: 'A', bucket_key: 'r_10', bucket_label: '10-19', cnt: 5 },
    { crowd_id: 'A', bucket_key: 'r_2', bucket_label: '2-9', cnt: 5 },
  ]
  const orderRes = mod.assembleDimensionResult({ dimension: dim, rows: orderDimRows, sources, enableTgi: false })
  assert.deepEqual(orderRes.buckets.map(b => [b.key, b.kind, b.sortOrder]), [
    ['r_2', 'RANGE', 0],
    ['r_10', 'RANGE', 1],
    ['s_b', 'VALUE', 2],
    ['__other__', 'OTHER', 3],
    ['__unknown__', 'UNKNOWN', 4],
  ])

  const numericLabelRows = [
    { crowd_id: 'A', bucket_key: 'n_10', bucket_label: '10', cnt: 1 },
    { crowd_id: 'A', bucket_key: 'n_2', bucket_label: '2', cnt: 1 },
    { crowd_id: 'A', bucket_key: 'n_1', bucket_label: '1', cnt: 1 },
  ]
  const numLabelRes = mod.assembleDimensionResult({ dimension: dim, rows: numericLabelRows, sources, enableTgi: false })
  assert.deepEqual(numLabelRes.buckets.map(b => b.key), ['n_1', 'n_2', 'n_10'])
})

runCase('assembleDimensionResult CROSS 完整笛卡尔格子补齐、排序与 getDimensionTitle', () => {
  const dim = {
    id: 'dc', kind: 'CROSS', display: displayBase,
    rowProperty: { propertyName: 'city' }, columnProperty: { propertyName: 'age' },
  }
  const rows = [
    { crowd_id: 'A', row_key: 's_b', row_label: 'b', col_key: 'n_10', col_label: '10', cnt: '12' },
    { crowd_id: 'A', row_key: 's_a', row_label: 'a', col_key: 'n_2', col_label: '2', cnt: '8' },
    { crowd_id: 'A', row_key: 's_b', row_label: 'b', col_key: 'n_2', col_label: '2', cnt: '5' },
  ]
  const res = mod.assembleDimensionResult({
    dimension: dim, rows, sources: [{ crowdId: 'A', name: 'A', role: 'TARGET', sampledUsers: 100, totalUsers: 100 }], enableTgi: false,
  })
  assert.deepEqual(res.buckets, [])
  assert.deepEqual(res.rowBuckets.map(b => [b.key, b.sortOrder]), [['s_a', 0], ['s_b', 1]])
  assert.deepEqual(res.columnBuckets.map(b => [b.key, b.sortOrder]), [['n_2', 0], ['n_10', 1]])
  assert.equal(Object.keys(res.series[0].cellValues).length, 4)
  assert.deepEqual(res.series[0].cellValues['s_a::n_10'], { count: 0, ratio: 0, tgi: null })
  assert.deepEqual(res.series[0].cellValues['s_b::n_10'], { count: 12, ratio: 0.12, tgi: null })
  assert.equal(res.bucketsTruncated, false)
  assert.equal(res.ratioBaseLabel, '占该人群总人数')
  assert.equal(res.ratiosMayExceedTotal, false)

  assert.equal(mod.getDimensionTitle({ ...dim, kind: 'PROPERTY', propertyName: 'city' }), 'city')
  assert.equal(mod.getDimensionTitle({ ...dim, kind: 'PROPERTY', propertyName: 'city', title: '  城市分布  ' }), '城市分布')
  assert.equal(mod.getDimensionTitle(dim), 'city × age')
  assert.equal(mod.getDimensionTitle({
    id: 'b1', kind: 'BEHAVIOR', behaviorMode: 'BEHAVIOR_METRIC', metric: 'COUNT', eventName: 'buy',
  }), 'buy·触发次数')
  assert.equal(mod.getDimensionTitle({
    id: 'b2', kind: 'BEHAVIOR', behaviorMode: 'BEHAVIOR_METRIC', metric: 'SUM', metricPropertyName: 'amount', eventName: 'buy',
  }), 'buy·amount累计值')
  assert.equal(mod.getDimensionTitle({
    id: 'b3', kind: 'BEHAVIOR', behaviorMode: 'EVENT_PROPERTY', propertyName: 'sku', valueMode: 'FIRST', eventName: 'buy',
  }), 'buy·sku（首次）')
  assert.equal(mod.getDimensionTitle({
    id: 'b4', kind: 'BEHAVIOR', behaviorMode: 'EVENT_PROPERTY', propertyName: 'sku', valueMode: 'LAST', eventName: 'buy',
  }), 'buy·sku（末次）')
  assert.equal(mod.getDimensionTitle({
    id: 'b5', kind: 'BEHAVIOR', behaviorMode: 'EVENT_PROPERTY', propertyName: 'sku', valueMode: 'REACH', eventName: 'buy',
  }), 'buy·sku（触达人数）')
})

// ---------- 11. pickSignificantFeatures ----------
runCase('pickSignificantFeatures 过滤 OTHER/UNKNOWN/tgi null/小样本/低占比并按 TGI 排序', () => {
  const mkBucket = (key, kind, label) => ({ key, kind, label, sortOrder: 0 })
  const mkVal = (count, ratio, tgi) => ({ count, ratio, tgi })
  const result = {
    queryId: 'q1', updateTime: '2026-12-22T00:00:00Z', dataEndDate: '2026-12-21', sampleRate: 1, tgiEnabled: true,
    crowdSummaries: [
      { crowdId: 'A', name: '目标', role: 'TARGET', totalUsers: 100, sampledUsers: 100, source: { type: 'RULE', rule: simpleRule } },
      { crowdId: 'B', name: '对比', role: 'COMPARISON', totalUsers: 100, sampledUsers: 100, source: { type: 'SEGMENT', segmentId: 's' } },
    ],
    results: [
      {
        dimensionId: 'd1', kind: 'PROPERTY', title: '城市',
        buckets: [
          mkBucket('s_hi', 'VALUE', '高TGI'),
          mkBucket('s_tie_a', 'VALUE', '同TGI大count'),
          mkBucket('s_tie_b', 'VALUE', '同TGI小count'),
          mkBucket('r_0', 'RANGE', '[0, 10)'),
          mkBucket('__other__', 'OTHER', '其他'),
          mkBucket('__unknown__', 'UNKNOWN', '未知'),
          mkBucket('s_null', 'VALUE', '无TGI'),
          mkBucket('s_small', 'VALUE', '小样本'),
          mkBucket('s_low_ratio', 'VALUE', '低占比'),
        ],
        series: [
          {
            crowdId: 'A', name: '目标', role: 'TARGET', totalUsers: 100, sampledUsers: 100, denominator: 100,
            values: {
              s_hi: mkVal(50, 0.5, 250),
              s_tie_a: mkVal(80, 0.8, 200),
              s_tie_b: mkVal(40, 0.4, 200),
              r_0: mkVal(30, 0.3, 150),
              __other__: mkVal(100, 1, 500),
              __unknown__: mkVal(100, 1, 500),
              s_null: mkVal(90, 0.9, null),
              s_small: mkVal(5, 0.5, 900),
              s_low_ratio: mkVal(100, 0.0005, 800),
            },
          },
          {
            crowdId: 'B', name: '对比', role: 'COMPARISON', totalUsers: 100, sampledUsers: 100, denominator: 100,
            values: { s_hi: mkVal(20, 0.2, 180) },
          },
        ],
        baselineSummary: {
          denominator: 100,
          values: {
            s_hi: mkVal(20, 0.2, null),
            s_tie_a: mkVal(40, 0.4, null),
            s_tie_b: mkVal(20, 0.2, null),
            r_0: mkVal(20, 0.2, null),
          },
        },
        ratioBaseLabel: '', ratiosMayExceedTotal: false, bucketsTruncated: false,
      },
      {
        dimensionId: 'd_err', kind: 'PROPERTY', title: '错误维度', error: 'CH 查询超时',
        buckets: [mkBucket('s_err', 'VALUE', 'err')],
        series: [{ crowdId: 'A', name: '目标', role: 'TARGET', totalUsers: 100, sampledUsers: 100, denominator: 100, values: { s_err: mkVal(90, 0.9, 999) } }],
        ratioBaseLabel: '', ratiosMayExceedTotal: false, bucketsTruncated: false,
      },
    ],
  }

  const picked = mod.pickSignificantFeatures({ result })
  assert.deepEqual(picked, [
    { dimensionId: 'd1', dimensionTitle: '城市', bucketLabel: '高TGI', ratio: 0.5, baselineRatio: 0.2, tgi: 250, count: 50 },
    { dimensionId: 'd1', dimensionTitle: '城市', bucketLabel: '同TGI大count', ratio: 0.8, baselineRatio: 0.4, tgi: 200, count: 80 },
    { dimensionId: 'd1', dimensionTitle: '城市', bucketLabel: '同TGI小count', ratio: 0.4, baselineRatio: 0.2, tgi: 200, count: 40 },
    { dimensionId: 'd1', dimensionTitle: '城市', bucketLabel: '[0, 10)', ratio: 0.3, baselineRatio: 0.2, tgi: 150, count: 30 },
  ])

  assert.equal(mod.pickSignificantFeatures({ result, limit: 2 }).length, 2)
  assert.deepEqual(mod.pickSignificantFeatures({ result, targetCrowdId: 'B' }), [
    { dimensionId: 'd1', dimensionTitle: '城市', bucketLabel: '高TGI', ratio: 0.2, baselineRatio: 0.2, tgi: 180, count: 20 },
  ])
  assert.deepEqual(mod.pickSignificantFeatures({ result, targetCrowdId: 'NOT_EXIST' }), [])
})

// ---------- 补丁测试：COUNT 补集语义与 attachBucketRanges ----------

runCase('补丁A：COUNT 条件在候选用户集上的精确补集语义（EQ 0 / LT / LTE / GTE 0 等）', () => {
  const genCount = (compareType, compareValue) => mod.generateRuleUserSetSql({
    rule: {
      conditionGroups: [{
        logic: 'AND',
        conditions: [{
          type: 'BEHAVIOR', eventName: 'cnt_target_ev', aggregator: 'COUNT', compareType, compareValue,
          timeRange: ['2026-12-01', '2026-12-10'],
        }],
      }],
    },
    maxEndDate: '2026-12-21',
  })

  const havingParam = (res, pattern) => {
    const m = res.sql.match(pattern)
    assert.ok(m, `未匹配到 HAVING count() 片段: ${res.sql}`)
    return res.params[m[1]]
  }

  // EQ 0 -> NOT IN(未 GROUP BY 的事件触发集合)
  const eq0 = assertAllParamsBound(genCount('EQ', 0))
  assert.ok(eq0.sql.includes('u.event_match_key NOT IN (SELECT DISTINCT '))
  assert.ok(!eq0.sql.includes('HAVING count()'))
  assert.ok(Object.values(eq0.params).includes('cnt_target_ev'))

  // LT 2 -> NOT IN(count >= 2)
  const lt2 = assertAllParamsBound(genCount('LT', 2))
  assert.ok(lt2.sql.includes('u.event_match_key NOT IN (SELECT '))
  assert.ok(!lt2.sql.includes('u.event_match_key IN (SELECT '))
  assert.ok(lt2.sql.includes('HAVING count() >='))
  assert.equal(havingParam(lt2, /HAVING count\(\) >= \{([a-zA-Z0-9_]+):Int64\}/), '2')

  // LT 0 -> 0 = 1（无事件表扫描）
  const lt0 = assertAllParamsBound(genCount('LT', 0))
  assert.ok(lt0.sql.includes('0 = 1'))
  assert.ok(!lt0.sql.includes('final_event_log'))
  assert.ok(!lt0.sql.includes('HAVING count()'))

  // LTE 0 -> NOT IN(count > 0)
  const lte0 = assertAllParamsBound(genCount('LTE', 0))
  assert.ok(lte0.sql.includes('u.event_match_key NOT IN (SELECT '))
  assert.ok(lte0.sql.includes('HAVING count() >'))
  assert.ok(!lte0.sql.includes('HAVING count() >='))
  assert.equal(havingParam(lte0, /HAVING count\(\) > \{([a-zA-Z0-9_]+):Int64\}/), '0')

  // GTE 0 -> 1 = 1（纯常量谓词）
  const gte0 = assertAllParamsBound(genCount('GTE', 0))
  assert.ok(gte0.sql.includes('1 = 1'))
  assert.ok(!gte0.sql.includes('HAVING count()'))
  assert.ok(!gte0.sql.includes('final_event_log'))

  // GTE 2 / GT 0 / EQ 2 / LTE 2 常规形态保持正确
  const gte2 = assertAllParamsBound(genCount('GTE', 2))
  assert.ok(gte2.sql.includes('u.event_match_key IN (SELECT ') && !gte2.sql.includes('u.event_match_key NOT IN'))
  assert.equal(havingParam(gte2, /HAVING count\(\) >= \{([a-zA-Z0-9_]+):Int64\}/), '2')

  const gt0 = assertAllParamsBound(genCount('GT', 0))
  assert.ok(gt0.sql.includes('u.event_match_key IN (SELECT ') && gt0.sql.includes('HAVING count() >'))
  assert.equal(havingParam(gt0, /HAVING count\(\) > \{([a-zA-Z0-9_]+):Int64\}/), '0')

  const eq2 = assertAllParamsBound(genCount('EQ', 2))
  assert.ok(eq2.sql.includes('u.event_match_key IN (SELECT '))
  assert.equal(havingParam(eq2, /HAVING count\(\) = \{([a-zA-Z0-9_]+):Int64\}/), '2')

  const lte2 = assertAllParamsBound(genCount('LTE', 2))
  assert.ok(lte2.sql.includes('u.event_match_key NOT IN (SELECT '))
  assert.equal(havingParam(lte2, /HAVING count\(\) > \{([a-zA-Z0-9_]+):Int64\}/), '2')

  // 混合条件组下 0 次补集不污染同组其它条件括号优先级
  const mixed = assertAllParamsBound(mod.generateRuleUserSetSql({
    rule: {
      conditionGroups: [{
        logic: 'OR',
        conditions: [
          { type: 'BEHAVIOR', eventName: 'ev_a', aggregator: 'COUNT', compareType: 'GTE', compareValue: 0, timeRange: ['2026-12-01', '2026-12-10'] },
          { type: 'PROPERTY', filter: { propertyName: 'city', compareType: 'EQUAL', propertyValue: '北京' } },
        ],
      }],
    },
    userProperties: userPropList,
    maxEndDate: '2026-12-21',
  }))
  assert.ok(mixed.sql.includes('1 = 1 OR'))
})

runCase('补丁B：attachBucketRanges 为一维与 CROSS 桶补齐精确 range 且不修改原对象', () => {
  assert.equal(typeof mod.attachBucketRanges, 'function', 'portrait-result-assembler 必须导出 attachBucketRanges')

  const customDim = {
    id: 'p_cust', kind: 'PROPERTY', propertyName: 'score', propertyType: 'float', numericMode: 'CUSTOM',
    numericBuckets: [{ min: 10, max: 20, label: '自定义名称甲' }, { min: 0.5, max: 2.5 }, { min: null, max: 10 }],
    display: displayBase,
  }
  const inputResult = {
    dimensionId: 'p_cust', kind: 'PROPERTY', title: '分数',
    buckets: [
      { key: 'r_0', label: '自定义名称甲', kind: 'RANGE', sortOrder: 0 },
      { key: 'r_1', label: '区间二', kind: 'RANGE', sortOrder: 1 },
      { key: 'r_2', label: '低值区间', kind: 'RANGE', sortOrder: 2 },
      { key: '__other__', label: '其他', kind: 'OTHER', sortOrder: 3 },
      { key: 's_x', label: 'x', kind: 'VALUE', sortOrder: 4 },
    ],
    series: [], ratioBaseLabel: '占该人群总人数', ratiosMayExceedTotal: false, bucketsTruncated: false,
  }
  const out = mod.attachBucketRanges(inputResult, customDim)
  assert.notEqual(out, inputResult)
  assert.notEqual(out.buckets, inputResult.buckets)
  assert.deepEqual(inputResult.buckets[0], { key: 'r_0', label: '自定义名称甲', kind: 'RANGE', sortOrder: 0 })
  assert.deepEqual(out.buckets[0], {
    key: 'r_0', label: '自定义名称甲', kind: 'RANGE', sortOrder: 0, range: { min: 10, max: 20 },
  })
  assert.deepEqual(out.buckets[1].range, { min: 0.5, max: 2.5 })
  assert.deepEqual(out.buckets[2].range, { min: null, max: 10 })
  assert.ok(Object.prototype.hasOwnProperty.call(out.buckets[2].range, 'min'))
  assert.equal(out.buckets[2].range.min, null)
  assert.ok(!Object.prototype.hasOwnProperty.call(out.buckets[3], 'range'), 'OTHER 桶不应带 range 键')
  assert.ok(!Object.prototype.hasOwnProperty.call(out.buckets[4], 'range'), 'VALUE 桶不应带 range 键')

  // PROPERTY DEFAULT 取 resolvedNumericBuckets；无配置时原样返回新对象不抛错
  const defDim = { id: 'p_def', kind: 'PROPERTY', propertyName: 'age', propertyType: 'number', numericMode: 'DEFAULT', display: displayBase }
  const defOut = mod.attachBucketRanges(inputResult, defDim, { p_def: [{ min: null, max: -5 }, { min: -5, max: 99 }] })
  assert.deepEqual(defOut.buckets[0].range, { min: null, max: -5 })
  assert.deepEqual(defOut.buckets[1].range, { min: -5, max: 99 })
  const noMapOut = mod.attachBucketRanges(inputResult, defDim)
  assert.notEqual(noMapOut, inputResult)
  assert.deepEqual(noMapOut.buckets, inputResult.buckets)

  // BEHAVIOR_METRIC CUSTOM 与 DEFAULT
  const bmCustDim = {
    id: 'bm_c', kind: 'BEHAVIOR', behaviorMode: 'BEHAVIOR_METRIC', metric: 'SUM', numericMode: 'CUSTOM',
    numericBuckets: [{ min: 0, max: 0.5 }, { min: 0.5, max: null }], eventName: 'pay', timeRange: ['2026-12-01', '2026-12-10'], display: displayBase,
  }
  const bmCustOut = mod.attachBucketRanges(inputResult, bmCustDim)
  assert.deepEqual(bmCustOut.buckets[0].range, { min: 0, max: 0.5 })
  assert.deepEqual(bmCustOut.buckets[1].range, { min: 0.5, max: null })

  const bmDefDim = { ...bmCustDim, id: 'bm_d', numericMode: 'DEFAULT', numericBuckets: undefined }
  const bmDefOut = mod.attachBucketRanges(inputResult, bmDefDim, { bm_d: [{ min: 1, max: 2 }] })
  assert.deepEqual(bmDefOut.buckets[0].range, { min: 1, max: 2 })

  // CROSS row/col 分别取 :row / :column resolved buckets 与自身 CUSTOM 配置
  const crossDim = {
    id: 'cx', kind: 'CROSS', display: displayBase,
    rowProperty: { propertyName: 'age', numericMode: 'DEFAULT' },
    columnProperty: { propertyName: 'score', numericMode: 'CUSTOM', numericBuckets: [{ min: 0.1, max: 0.9 }, { min: 0.9, max: 5.5 }] },
  }
  const crossResult = {
    ...inputResult,
    dimensionId: 'cx', kind: 'CROSS', buckets: [],
    rowBuckets: [
      { key: 'r_0', label: '行低', kind: 'RANGE', sortOrder: 0 },
      { key: 'r_1', label: '行高', kind: 'RANGE', sortOrder: 1 },
    ],
    columnBuckets: [
      { key: 'r_0', label: '列区间1', kind: 'RANGE', sortOrder: 0 },
      { key: '__unknown__', label: '未知', kind: 'UNKNOWN', sortOrder: 1 },
    ],
  }
  const crossOut = mod.attachBucketRanges(crossResult, crossDim, { 'cx:row': [{ min: null, max: 18 }, { min: 18, max: null }] })
  assert.notEqual(crossOut, crossResult)
  assert.deepEqual(crossOut.buckets, [])
  assert.deepEqual(crossOut.rowBuckets[0].range, { min: null, max: 18 })
  assert.deepEqual(crossOut.rowBuckets[1].range, { min: 18, max: null })
  assert.deepEqual(crossOut.columnBuckets[0].range, { min: 0.1, max: 0.9 })
  assert.equal(crossOut.columnBuckets[0].label, '列区间1')
  assert.ok(!Object.prototype.hasOwnProperty.call(crossOut.columnBuckets[1], 'range'))
  assert.deepEqual(crossResult.rowBuckets[0], { key: 'r_0', label: '行低', kind: 'RANGE', sortOrder: 0 })
})

runCase('补丁C：一维数值区间桶在所有人群计数为 0 时仍补齐桶定义、0 值 series 与基准项且不破坏原值', () => {
  const dimension = {
    id: 'p_custom_zero', kind: 'PROPERTY', propertyName: 'score', propertyType: 'number',
    numericMode: 'CUSTOM',
    numericBuckets: [
      { min: null, max: 1, label: '0次' },
      { min: 1, max: 5, label: '1-4次' },
      { min: 5, max: null },
    ],
    display: displayBase,
  }
  const assembled = mod.assembleDimensionResult({
    dimension,
    rows: [
      { crowd_id: 'target', bucket_key: 'r_1', bucket_label: '1-4次', cnt: '40' },
      { crowd_id: 'target', bucket_key: '__unknown__', bucket_label: '未知', cnt: '10' },
      { crowd_id: 'comparison_0', bucket_key: 'r_1', bucket_label: '1-4次', cnt: '20' },
      { crowd_id: '__baseline__', bucket_key: 'r_1', bucket_label: '1-4次', cnt: '60' },
    ],
    sources: [
      { crowdId: 'target', name: '目标人群', role: 'TARGET', sampledUsers: 100, totalUsers: 100 },
      { crowdId: 'comparison_0', name: '对比人群1', role: 'COMPARISON', sampledUsers: 50, totalUsers: 50 },
    ],
    baselineSource: { name: '基准人群', sampledUsers: 200, totalUsers: 200 },
    enableTgi: true,
  })
  assert.ok(!assembled.buckets.some(b => b.key === 'r_0'), '前置条件：全 0 区间 r_0 不在 GROUP BY rows 产生的 buckets 中')
  assert.ok(!assembled.buckets.some(b => b.key === 'r_2'), '前置条件：全 0 区间 r_2 也不在 rows 产生的 buckets 中')

  const origBucketCount = assembled.buckets.length
  const origTargetR1 = assembled.series[0].values.r_1
  const origBaseR1 = assembled.baselineSummary.values.r_1
  const out = mod.attachBucketRanges(assembled, dimension, undefined)

  assert.deepEqual(out.buckets.map(b => b.key), ['r_0', 'r_1', 'r_2', '__unknown__'], '缺失区间桶补齐后按区间序号重排且位于其他桶之前')
  assert.deepEqual(out.buckets[0], { key: 'r_0', label: '0次', kind: 'RANGE', sortOrder: 0, range: { min: null, max: 1 } })
  assert.deepEqual(out.buckets[2].range, { min: 5, max: null })
  assert.equal(out.buckets[2].label, '[5, +∞)', '无自定义 label 时回退与 numericBucketLabel 一致的文案')
  assert.equal(out.buckets[0].sortOrder < out.buckets[1].sortOrder, true)
  for (const b of out.buckets) {
    if (b.kind === 'RANGE') {
      assert.ok(Object.prototype.hasOwnProperty.call(b, 'range'))
      assert.deepEqual(b.range, b.key === 'r_0' ? { min: null, max: 1 } : b.key === 'r_1' ? { min: 1, max: 5 } : { min: 5, max: null })
    } else {
      assert.equal(Object.prototype.hasOwnProperty.call(b, 'range'), false, `非 RANGE 桶 ${b.key} 不得带 range 键`)
    }
  }

  for (const s of out.series) {
    assert.deepEqual(s.values.r_0, { count: 0, ratio: 0, tgi: null }, '基准 ratio 为 0 时新增空桶 tgi 为 null')
    assert.deepEqual(s.values.r_2, { count: 0, ratio: 0, tgi: null })
  }
  assert.equal(out.series[0].values.r_1, origTargetR1, '原已存在桶的 metric 值不被修改')
  assert.deepEqual(out.series[0].values.r_1, { count: 40, ratio: 0.4, tgi: 133.33 })

  assert.deepEqual(out.baselineSummary.values.r_0, { count: 0, ratio: 0, tgi: null })
  assert.equal(out.baselineSummary.values.r_1, origBaseR1, '基准原有桶 metric 不变')

  assert.equal(assembled.buckets.length, origBucketCount, '不修改入参 result.buckets')
  assert.equal(Object.prototype.hasOwnProperty.call(assembled.series[0].values, 'r_0'), false, '不修改入参 series.values')

  const defDim = { id: 'p_def_zero', kind: 'PROPERTY', propertyName: 'age', propertyType: 'number', numericMode: 'DEFAULT', display: displayBase }
  const defAssembled = mod.assembleDimensionResult({
    dimension: defDim,
    rows: [{ crowd_id: 'target', bucket_key: 'r_1', bucket_label: '20-30', cnt: '50' }],
    sources: [{ crowdId: 'target', name: '目标人群', role: 'TARGET', sampledUsers: 100, totalUsers: 100 }],
    enableTgi: false,
  })
  const defOut = mod.attachBucketRanges(defAssembled, defDim, { p_def_zero: [{ min: null, max: 20, label: '20以下' }, { min: 20, max: 30 }] })
  assert.deepEqual(defOut.buckets.map(b => b.key), ['r_0', 'r_1'])
  assert.equal(defOut.buckets[0].label, '20以下')
  assert.deepEqual(defOut.buckets[0].range, { min: null, max: 20 })
  assert.deepEqual(defOut.series[0].values.r_0, { count: 0, ratio: 0, tgi: null }, '未开启 TGI 时新增桶 tgi 为 null')
  assert.equal(Object.prototype.hasOwnProperty.call(defOut, 'baselineSummary'), false)

  const crossAssembled = mod.attachBucketRanges({ dimensionId: 'c1', kind: 'CROSS', title: 'c', buckets: [], rowBuckets: [{ key: 'r_1', label: 'r1', kind: 'RANGE', sortOrder: 0 }], columnBuckets: [], series: [], ratioBaseLabel: '', ratiosMayExceedTotal: false, bucketsTruncated: false }, { ...dimension, id: 'c1', kind: 'CROSS', rowProperty: { propertyName: 'score', numericMode: 'CUSTOM', numericBuckets: dimension.numericBuckets }, columnProperty: { propertyName: 'score2', numericMode: 'DISCRETE' } })
  assert.deepEqual(crossAssembled.rowBuckets.map(b => b.key), ['r_1'], 'CROSS 轴桶不强制补全零计数轴')
})

runCase('IM-3：分位数/交叉Top/属性/CROSS 分布的 latest_users 右侧不按全局 appId 过滤，选人子查询保留 appId', () => {
  const userMeta = makeUserMeta()
  const eventMeta = makeEventMeta()
  const pickLu = sql => {
    const m = sql.match(/LEFT JOIN \((SELECT app_id, user_id, argMax\(profile_json[\s\S]*?)\) AS lu ON/)
    assert.ok(m, `缺少 lu 子查询: ${sql}`)
    return m[1]
  }

  const session1 = mod.createSqlSession()
  const targetUserSetSql = mod.buildRuleUserSetSubquery({ rule: simpleRule, appId: 'app-from-rule', maxEndDate: '2026-12-21' }, userMeta, eventMeta, session1)
  const propDim = { id: 'p_city_q', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string', numericMode: 'DISCRETE', display: displayBase }
  void propDim
  const ageDim = { id: 'p_age_q', kind: 'PROPERTY', propertyName: 'age', propertyType: 'number', numericMode: 'DEFAULT', display: displayBase }
  const qRes = assertAllParamsBound(mod.generateDimensionQuantilePrequerySql(ageDim, targetUserSetSql, {
    appId: 'app-global', defaultProfileAsOf: '2026-12-20', userMeta, eventMeta, session: session1, maxEndDate: '2026-12-21',
  }))
  assert.ok(!pickLu(qRes.sql).includes('app_id ='), '分位数预查询 lu 不得按全局 appId 过滤')

  const crossDim = {
    id: 'c_im3', kind: 'CROSS', crossAxisTopN: 10, display: displayBase,
    rowProperty: { propertyName: 'city', numericMode: 'DISCRETE' },
    columnProperty: { propertyName: 'province', numericMode: 'DISCRETE' },
  }
  const topRes = assertAllParamsBound(mod.generateDimensionCrossTopPrequerySql(crossDim, targetUserSetSql, {
    appId: 'app-global', defaultProfileAsOf: '2026-12-20', userMeta, session: session1,
  }))
  assert.ok(!pickLu(topRes.sql).includes('app_id ='), '交叉 Top 预查询 lu 不得按全局 appId 过滤')

  const sources = [{ crowdId: 'target', userSetSql: targetUserSetSql }]
  const propDist = assertAllParamsBound(mod.generateDimensionDistributionSql({ ...propDim }, {
    sources, userMeta, eventMeta, session: session1, appId: 'app-global', defaultProfileAsOf: '2026-12-20',
  }))
  assert.ok(!pickLu(propDist.sql).includes('app_id ='), 'PROPERTY 分布 lu 不得按全局 appId 过滤')

  const crossDist = assertAllParamsBound(mod.generateDimensionDistributionSql(crossDim, {
    sources, userMeta, eventMeta, session: session1, appId: 'app-global', defaultProfileAsOf: '2026-12-20',
    resolvedCrossAxes: { c_im3: { rowKeys: ['s_上海'], columnKeys: ['s_浙江'] } },
  }))
  assert.ok(!pickLu(crossDist.sql).includes('app_id ='), 'CROSS 分布 lu 不得按全局 appId 过滤')
  assert.ok(crossDist.sql.includes('app_id ='), '选人 userSetSql 中的规则 appId 过滤保留')
})

runCase('M-9a：空字符串桶 label 显示「(空字符串)」而非 s_，UNKNOWN/OTHER 文案不变', () => {
  const res = mod.assembleDimensionResult({
    dimension: { id: 'p_str', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string', numericMode: 'DISCRETE', display: displayBase },
    rows: [
      { crowd_id: 'target', bucket_key: 's_', bucket_label: '', cnt: 5 },
      { crowd_id: 'target', bucket_key: '__unknown__', bucket_label: '', cnt: 2 },
      { crowd_id: 'target', bucket_key: '__other__', bucket_label: '', cnt: 1 },
    ],
    sources: [{ crowdId: 'target', name: '目标', role: 'TARGET', sampledUsers: 10, totalUsers: 10 }],
    enableTgi: false,
  })
  const b0 = res.buckets.find(b => b.key === 's_')
  assert.ok(b0, '应保留 s_ 桶')
  assert.equal(b0.label, '(空字符串)')
  assert.equal(res.buckets.find(b => b.key === '__unknown__').label, '未知')
  assert.equal(res.buckets.find(b => b.key === '__other__').label, '其他')
})

runCase('M-9b：Top100 候选保护 __unknown__ 与 __other__ 及区间桶不被裁掉', () => {
  const rows = []
  for (let i = 0; i < 120; i++) {
    rows.push({ crowd_id: 'target', bucket_key: `s_k${i}`, bucket_label: `K${i}`, cnt: 100 + i })
  }
  for (let i = 0; i < 20; i++) {
    rows.push({ crowd_id: 'target', bucket_key: `r_${i}`, bucket_label: `区间${i}`, cnt: 0 })
  }
  rows.push({ crowd_id: 'target', bucket_key: '__unknown__', bucket_label: '未知', cnt: 1 })
  rows.push({ crowd_id: 'target', bucket_key: '__other__', bucket_label: '其他', cnt: 1 })
  const res = mod.assembleDimensionResult({
    dimension: { id: 'p_many', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string', numericMode: 'DISCRETE', display: displayBase },
    rows,
    sources: [{ crowdId: 'target', name: '目标', role: 'TARGET', sampledUsers: 5000, totalUsers: 5000 }],
    enableTgi: false,
  })
  const keys = new Set(res.buckets.map(b => b.key))
  assert.equal(res.bucketsTruncated, true)
  assert.equal(res.buckets.length, 100)
  assert.ok(keys.has('__unknown__'), '__unknown__ 仅 1 人也不得被 Top100 裁掉')
  assert.ok(keys.has('__other__'), '__other__ 仅 1 人也不得被 Top100 裁掉')
  for (let i = 0; i < 20; i++) assert.ok(keys.has(`r_${i}`), `r_${i} 区间桶应保护保留`)
})

runCase('M-9c：attachBucketRanges 不依赖客户端过期 propertyType，CUSTOM/DEFAULT 区间均补 range 与 0 桶', () => {
  const customDim = {
    id: 'p_stale_c', kind: 'PROPERTY', propertyName: 'age', propertyType: 'string', numericMode: 'CUSTOM',
    numericBuckets: [{ min: 0, max: 10, label: '低' }, { min: 10, max: 20, label: '中' }], display: displayBase,
  }
  const customIn = {
    dimensionId: 'p_stale_c', kind: 'PROPERTY', title: 'age',
    buckets: [{ key: 'r_0', label: '低', kind: 'RANGE', sortOrder: 0 }],
    series: [{ crowdId: 'target', name: '目标', role: 'TARGET', totalUsers: 10, sampledUsers: 10, denominator: 10, values: { r_0: { count: 5, ratio: 0.5, tgi: null } } }],
    ratioBaseLabel: '', ratiosMayExceedTotal: false, bucketsTruncated: false,
  }
  const customOut = mod.attachBucketRanges(customIn, customDim)
  assert.deepEqual(customOut.buckets.map(b => b.key), ['r_0', 'r_1'])
  assert.deepEqual(customOut.buckets[0].range, { min: 0, max: 10 })
  assert.deepEqual(customOut.buckets[1].range, { min: 10, max: 20 })
  assert.deepEqual(customOut.series[0].values.r_1, { count: 0, ratio: 0, tgi: null })

  const defDim = { ...customDim, id: 'p_stale_d', numericMode: 'DEFAULT', numericBuckets: undefined }
  const defOut = mod.attachBucketRanges(customIn, defDim, { p_stale_d: [{ min: null, max: 5 }, { min: 5, max: 15 }] })
  assert.ok(defOut.buckets.some(b => b.key === 'r_1' && b.range && b.range.min === 5 && b.range.max === 15), 'DEFAULT 模式忽略过期 propertyType 补 range 与 0 桶')
  assert.ok(defOut.series[0].values.r_1 && defOut.series[0].values.r_1.count === 0)
})

console.log(`\n用户群画像 SQL Builder 与结果组装全部 ${passed} 个用例通过`)
