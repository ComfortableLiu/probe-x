const assert = require('node:assert/strict')
const { execSync } = require('node:child_process')
const { mkdirSync, readFileSync } = require('node:fs')
const { resolve } = require('node:path')

const rootDir = resolve(__dirname, '..')
const entryFile = 'libs/shared-types/src/lib/types/request/user-analysis/property.ts'
const bundleFile = resolve(rootDir, 'tmp/.user-property-contract.bundle.cjs')

mkdirSync(resolve(rootDir, 'tmp'), { recursive: true })
execSync(
  `npx esbuild ${entryFile} --bundle --platform=node --format=cjs --tsconfig=libs/shared-types/tsconfig.json --outfile=tmp/.user-property-contract.bundle.cjs`,
  { cwd: rootDir, stdio: 'inherit' },
)

const {
  USER_PROFILE_EVENT_NAME,
  USER_PROPERTY_METRIC_ALIAS,
  userPropertyDimensionAlias,
} = require(bundleFile)

assert.equal(USER_PROFILE_EVENT_NAME, '$user_profile_set')
assert.equal(USER_PROPERTY_METRIC_ALIAS, 'metric_value')
assert.equal(userPropertyDimensionAlias(0), 'dim_0')
assert.equal(userPropertyDimensionAlias(4), 'dim_4')
assert.throws(() => userPropertyDimensionAlias(5), /维度/)

const topicSource = readFileSync(resolve(rootDir, 'libs/shared-types/src/lib/types/topic.ts'), 'utf8')
assert.match(topicSource, /TOPIC_PRELIMINARY_DATA_PROCESSING_USER_PROFILE\s*=\s*'user_profile\.to\.preliminary_data_processing'/)

for (const file of ['scripts/init-clickhouse.sql', 'scripts/migrations/20261127-user-property-analysis.sql']) {
  const sql = readFileSync(resolve(rootDir, file), 'utf8')
  assert.match(sql, /CREATE TABLE IF NOT EXISTS users\s*\(/, `${file} 应创建 users`)
  assert.match(sql, /ORDER BY\s*\(app_id,\s*user_id,\s*updated_at,\s*event_id\)/, `${file} users 排序键不符合约定`)
  assert.match(sql, /CREATE TABLE IF NOT EXISTS user_property_meta\s*\(/, `${file} 应创建 user_property_meta`)
  assert.match(sql, /ORDER BY\s*\(app_id,\s*property_name,\s*property_type\)/, `${file} 元数据排序键不符合约定`)
}

console.log('用户属性分析共享契约与 DDL 测试通过')
