require('reflect-metadata')
const assert = require('node:assert/strict')
const { test } = require('node:test')
require('ts-node').register({
  transpileOnly: true,
  skipProject: true,
  compilerOptions: { target: 'ES2022', module: 'CommonJS', moduleResolution: 'node', experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true },
})

const { normalizeUserProfile } = require('../apps/preliminary-data-processing-service/src/module/kafka-consumer/user-profile.ts')
const { UserProfileService } = require('../apps/preliminary-data-processing-service/src/module/kafka-consumer/user-profile.service.ts')
const { KafkaConsumerService } = require('../apps/preliminary-data-processing-service/src/module/kafka-consumer/kafka-consumer.service.ts')

function createRecord(profile = { user_id: 0 }) {
  return {
    event_id: 'profile-event-1',
    app_id: 'app-1',
    web_site: 'example.com',
    user_id: String(profile.user_id ?? ''),
    profile_json: JSON.stringify(profile),
    updated_at: '2026-11-27T08:00:00.000Z',
    received_at: '2026-11-27T08:00:01.000Z',
  }
}

test('normalizeUserProfile 保留标量并推断属性类型', () => {
  const result = normalizeUserProfile(createRecord({
    user_id: 0,
    name: 'Alice',
    age: 30,
    score: 90.5,
    active: true,
    registered_at: '2026-01-02',
    last_login: '2026-11-27T08:00:00.000Z',
    not_a_date: '2026-99-99',
    invalid_leap_day: '2026-02-29',
    invalid_month_day: '2026-02-30',
    valid_leap_day: '2028-02-29',
    invalid_hour: '2026-01-01T25:00:00Z',
    nullable: null,
    nested: { ignored: true },
    list: [1, 2],
  }))

  assert.equal(result.user.user_id, '0')
  const profile = JSON.parse(result.user.profile_json)
  assert.equal(profile.user_id, '0')
  assert.equal(profile.nullable, null)
  assert.equal('nested' in profile, false)
  assert.equal('list' in profile, false)

  const types = Object.fromEntries(result.metadata.map(item => [item.property_name, item.property_type]))
  assert.deepEqual(types, {
    name: 'string',
    age: 'number',
    score: 'float',
    active: 'boolean',
    registered_at: 'date',
    last_login: 'date',
    not_a_date: 'string',
    invalid_leap_day: 'string',
    invalid_month_day: 'string',
    valid_leap_day: 'date',
    invalid_hour: 'string',
  })
  assert.deepEqual(normalizeUserProfile(result.user), result)
})

test('normalizeUserProfile 拒绝无效 JSON、空 profile 和缺失用户 ID', () => {
  assert.throws(() => normalizeUserProfile({ ...createRecord(), profile_json: '{' }), /JSON/)
  assert.throws(() => normalizeUserProfile(createRecord({})), /user_id/)
  assert.throws(() => normalizeUserProfile(createRecord({ user_id: '  ' })), /user_id/)
  assert.throws(() => normalizeUserProfile({ ...createRecord(), event_id: '' }), /event_id/)
})

test('UserProfileService 重投可重复追加幂等数据，写入失败后可恢复', async () => {
  const inserts = []
  let failNext = false
  const clickhouse = {
    insert: async (table, rows) => {
      if (failNext) {
        failNext = false
        throw new Error('ClickHouse connection timeout')
      }
      inserts.push({ table, rows })
    },
  }
  const service = new UserProfileService(clickhouse)
  const record = createRecord({ user_id: 'a', province: 'Zhejiang' })

  await service.handle(record)
  await service.handle(record)
  assert.equal(inserts.filter(item => item.table === 'users').length, 2)
  assert.equal(inserts.filter(item => item.table === 'user_property_meta').length, 2)

  failNext = true
  const retryRecord = { ...record, event_id: 'profile-event-2' }
  await assert.rejects(service.handle(retryRecord), /timeout/)
  await service.handle(retryRecord)
  assert.equal(inserts.filter(item => item.table === 'users').length, 3)
})

test('profile 消费成功或脏数据后提交 offset，可重试错误不提交', async () => {
  const commits = []
  const inserts = []
  const clickhouse = { insert: async (table, rows) => { inserts.push({ table, rows }) } }
  const redis = { getClient: () => ({ status: 'ready' }) }
  const handled = []
  const profileService = {
    handle: async record => {
      handled.push(record.event_id)
      if (record.event_id === 'dirty') throw new Error('invalid profile')
      if (record.event_id === 'retry') throw new Error('connection timeout')
    },
  }
  const service = new KafkaConsumerService(clickhouse, redis, {}, profileService)
  const consume = (eventId, offset) => service.handleUserProfile(
    { ...createRecord(), event_id: eventId },
    { topic: 'profiles', partition: 0, offset },
    async rows => { commits.push(...rows) },
  )

  await consume('ok', 0)
  await consume('dirty', 1)
  await assert.rejects(consume('retry', 2), /timeout/)

  assert.deepEqual(handled, ['ok', 'dirty', 'retry'])
  assert.deepEqual(commits.map(item => item.offset), ['1', '2'])
  assert.equal(inserts.filter(item => item.table === 'error_log').length, 1)
})
