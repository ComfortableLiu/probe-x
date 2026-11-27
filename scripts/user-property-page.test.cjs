const assert = require('node:assert/strict')
require('ts-node').register({
  transpileOnly: true,
  skipProject: true,
  compilerOptions: { target: 'ES2022', module: 'CommonJS', moduleResolution: 'node', esModuleInterop: true },
})
const {
  normalizeUserPropertyQuery,
  validateUserPropertyQuery,
  formatDimensionValue,
  formatMetricValue,
  getUserPropertyMetricLabel,
  buildUserPropertyChartModel,
} = require('../apps/frontend/src/pages/user-analysis/property/utils.ts')

const properties = [
  { propertyName: 'user_id', propertyType: 'string', isBuiltin: true },
  { propertyName: 'province', propertyType: 'string' },
  { propertyName: 'age', propertyType: 'number' },
  { propertyName: 'registered_at', propertyType: 'date' },
]

const normalized = normalizeUserPropertyQuery({})
assert.deepEqual(normalized, {
  metric: { type: 'USER_COUNT' },
  filters: [],
  dimensions: [],
})
assert.equal(validateUserPropertyQuery(normalized, properties), '')
assert.equal(getUserPropertyMetricLabel({ type: 'USER_COUNT' }), '用户数')
assert.equal(getUserPropertyMetricLabel({ type: 'DISTINCT_COUNT', propertyName: 'province' }), 'province 去重数')
assert.equal(getUserPropertyMetricLabel({ type: 'AVG', propertyName: 'age' }), 'age 均值')

assert.match(validateUserPropertyQuery({ ...normalized, metric: { type: 'SUM' } }, properties), /属性/)
assert.match(validateUserPropertyQuery({ ...normalized, metric: { type: 'SUM', propertyName: 'province' } }, properties), /数值/)
assert.match(validateUserPropertyQuery({
  ...normalized,
  dimensions: Array.from({ length: 6 }, (_, index) => ({ propertyName: `p${index}`, propertyType: 'string' })),
}, properties), /最多/)
assert.match(validateUserPropertyQuery({
  ...normalized,
  dimensions: [{ propertyName: 'age', propertyType: 'number', numericMode: 'CUSTOM', numericBuckets: [{ min: 0, max: 40 }, { min: 35, max: 50 }] }],
}, properties), /重叠/)
assert.match(validateUserPropertyQuery({
  ...normalized,
  dimensions: [{ propertyName: 'age', propertyType: 'number', numericMode: 'CUSTOM', numericBuckets: [{ min: null, max: null }] }],
}, properties), /边界/)
assert.match(validateUserPropertyQuery({
  ...normalized,
  filters: [{ propertyName: 'province', propertyType: 'string', compareType: 'EQUAL', propertyValue: '' }],
}, properties), /筛选/)

assert.equal(formatDimensionValue(null), '空值')
assert.equal(formatDimensionValue(''), '空字符串')
assert.equal(formatDimensionValue(0), '0')
assert.equal(formatDimensionValue(true), '真')
assert.equal(formatMetricValue(null), '-')
assert.equal(formatMetricValue('9007199254740993'), '9007199254740993')

const chart = buildUserPropertyChartModel({
  rows: [
    { dim_0: '2026-01', metric_value: '2' },
    { dim_0: null, metric_value: 1 },
    { dim_0: '2026-03', metric_value: '9007199254740993' },
  ],
}, {
  metric: { type: 'USER_COUNT' },
  filters: [],
  dimensions: [{ propertyName: 'registered_at', propertyType: 'date', dateGranularity: 'MONTH' }],
})
assert.equal(chart.type, 'line')
assert.deepEqual(chart.xValues, ['2026-01', '2026-03', '空值'])
assert.deepEqual(chart.yValues, [2, null, 1])
assert.equal(chart.hasUnsafeValues, true)

for (const unsafeValue of ['9007199254740993.5', '9.007199254740993e15']) {
  const unsafeChart = buildUserPropertyChartModel({
    rows: [{ dim_0: '2026-01', metric_value: unsafeValue }],
  }, {
    metric: { type: 'USER_COUNT' },
    filters: [],
    dimensions: [{ propertyName: 'registered_at', propertyType: 'date', dateGranularity: 'MONTH' }],
  })
  assert.equal(unsafeChart.hasUnsafeValues, true, unsafeValue)
  assert.deepEqual(unsafeChart.yValues, [null])
}

console.log('属性分析页面纯函数测试通过')
