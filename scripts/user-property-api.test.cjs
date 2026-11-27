require('reflect-metadata')
const assert = require('node:assert/strict')
const { test } = require('node:test')
require('ts-node').register({
  transpileOnly: true,
  skipProject: true,
  compilerOptions: { target: 'ES2022', module: 'CommonJS', moduleResolution: 'node', experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true },
})
const { UserPropertyAnalysisService } = require('../apps/data-dashboard-api-service/src/api/user-analysis/user-property-analysis.service.ts')

test('属性列表包含内置 user_id 并标记类型冲突', async () => {
  const calls = []
  const clickhouse = {
    query: async (sql, params) => {
      calls.push({ sql, params })
      return [
        { property_name: 'province', property_types: ['string'] },
        { property_name: 'score', property_types: ['number', 'float'] },
        { property_name: 'kind', property_types: ['string', 'number'] },
        { property_name: 'user_id', property_types: ['string'] },
      ]
    },
  }
  const service = new UserPropertyAnalysisService(clickhouse)
  const result = await service.getUserPropertyList('app-1')

  assert.equal(result[0].propertyName, 'user_id')
  assert.equal(result[0].isBuiltin, true)
  assert.equal(result.length, 4)
  assert.equal(result.find(item => item.propertyName === 'score').typeConflict, false)
  assert.equal(result.find(item => item.propertyName === 'score').propertyType, 'float')
  assert.equal(result.find(item => item.propertyName === 'kind').typeConflict, true)
  assert.equal(calls[0].params.app_id, 'app-1')
})

test('无分组只查询 summary，有分组时截断到 1000 行', async () => {
  const queries = []
  const clickhouse = {
    query: async (sql, params, settings) => {
      queries.push({ sql, params, settings })
      if (sql.includes('LIMIT 1001')) {
        return Array.from({ length: 1001 }, (_, index) => ({ dim_0: `p${index}`, metric_value: index + 1 }))
      }
      if (sql.includes('property_types')) return []
      return [{ metric_value: '3' }]
    },
  }
  const service = new UserPropertyAnalysisService(clickhouse)
  const summary = await service.query({
    metric: { type: 'USER_COUNT' },
    filters: [],
    dimensions: [],
  })
  assert.deepEqual(summary, { rows: [], summary: { metric_value: '3' }, truncated: false })
  assert.equal(queries.length, 2, '一次元数据查询和一次 summary 查询')

  queries.length = 0
  const grouped = await service.query({
    metric: { type: 'USER_COUNT' },
    filters: [],
    dimensions: [{ propertyName: 'user_id', propertyType: 'string' }],
  })
  assert.equal(grouped.rows.length, 1000)
  assert.equal(grouped.rows[0].metric_value, '1')
  assert.equal(grouped.truncated, true)
  assert.deepEqual(grouped.summary, { metric_value: '3' })
  assert.equal(queries.length, 3, '一次元数据查询和两次分析查询')
  const analysisQueries = queries.filter(item => item.sql.includes('metric_value'))
  assert.equal(analysisQueries.length, 2)
  analysisQueries.forEach(item => {
    assert.equal(item.settings.output_format_json_quote_64bit_integers, 1)
    assert.equal(item.settings.output_format_json_quote_64bit_floats, 1)
  })
})

test('非法属性查询抛出业务异常', async () => {
  const clickhouse = { query: async () => [] }
  const service = new UserPropertyAnalysisService(clickhouse)
  await assert.rejects(service.query({
    metric: { type: 'DISTINCT_COUNT', propertyName: 'missing' },
    filters: [],
    dimensions: [],
  }), /不存在/)
})
