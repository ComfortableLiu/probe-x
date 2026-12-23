require('reflect-metadata')
const assert = require('node:assert/strict')
const Module = require('node:module')
const { readFileSync } = require('node:fs')
const { resolve, join } = require('node:path')
const ExcelJS = require('exceljs')

const rootDir = resolve(__dirname, '..')
const portraitDir = join(rootDir, 'apps/data-dashboard-api-service/src/api/user-analysis/portrait')
const srcDir = join(rootDir, 'apps/data-dashboard-api-service/src')

require('ts-node').register({
  transpileOnly: true,
  skipProject: true,
  compilerOptions: {
    target: 'ES2022',
    module: 'CommonJS',
    moduleResolution: 'node',
    experimentalDecorators: true,
    emitDecoratorMetadata: true,
    esModuleInterop: true,
    useDefineForClassFields: false,
  },
})

const origResolveFilename = Module._resolveFilename
Module._resolveFilename = function resolveWithAliases(request, parent, isMain, options) {
  if (typeof request === 'string' && request.startsWith('@src/')) {
    return origResolveFilename.call(this, join(srcDir, request.slice('@src/'.length)), parent, isMain, options)
  }
  if (typeof request === 'string' && request.startsWith('@modules/')) {
    return origResolveFilename.call(this, join(srcDir, 'modules', request.slice('@modules/'.length)), parent, isMain, options)
  }
  return origResolveFilename.call(this, request, parent, isMain, options)
}

let mod
try {
  const commonMod = require('@nestjs/common')
  const constantsMod = require('@nestjs/common/constants')
  mod = {
    ...require('@probe-x/shared-utils/src/lib/backend-common'),
    ...require('@probe-x/shared-types/src'),
    ...require(join(portraitDir, 'access.ts')),
    ...require(join(portraitDir, 'metadata.service.ts')),
    ...require(join(portraitDir, 'audience.service.ts')),
    ...require(join(portraitDir, 'segment.service.ts')),
    ...require(join(portraitDir, 'user-portrait.service.ts')),
    ...require(join(portraitDir, 'portrait-template.service.ts')),
    ...require(join(portraitDir, 'portrait-report.service.ts')),
    ...require(join(portraitDir, 'portrait-export.service.ts')),
    ...require(join(portraitDir, 'portrait-download.processor.ts')),
    ...require(join(portraitDir, 'portrait-export-workbook.ts')),
    ...require(join(portraitDir, 'user-portrait.controller.ts')),
    ...require(join(portraitDir, 'user-portrait.module.ts')),
    RequestMethod: commonMod.RequestMethod,
    PATH_METADATA: constantsMod.PATH_METADATA,
    METHOD_METADATA: constantsMod.METHOD_METADATA,
    SELF_DECLARED_DEPS_METADATA: constantsMod.SELF_DECLARED_DEPS_METADATA,
  }
} catch (err) {
  console.error('【模块加载失败】待实现的 Service/Controller/导出模块不存在或无法加载：')
  console.error(err && err.stack ? err.stack : String(err))
  process.exit(1)
}

const {
  PortraitMetadataService,
  UserPortraitAudienceService,
  UserPortraitSegmentService,
  UserPortraitService,
  UserPortraitTemplateService,
  UserPortraitReportService,
  UserPortraitExportService,
  UserPortraitDownloadProcessor,
  UserPortraitController,
  UserPortraitModule,
  mapWithConcurrency,
  buildPortraitWorkbook,
  canViewOwnedResource,
  canEditOwnedResource,
  normalizePage,
  validateNameAndScope,
  BusinessException,
  PORTRAIT_DOWNLOAD_TASK,
  PORTRAIT_DOWNLOAD_TASK_KEY,
  MAX_REPORT_JSON_SIZE,
  MetaPropertyType,
  MetaPropertyStatus,
  PATH_METADATA,
  METHOD_METADATA,
  SELF_DECLARED_DEPS_METADATA,
} = mod

// ---------- 测试基础设施 ----------

const cases = []
function test(name, fn) {
  cases.push({ name, fn })
}

function clone(v) {
  return v === undefined ? undefined : structuredClone(v)
}

function createFakeRepo(initialRows = []) {
  const rows = initialRows.map(clone)
  let nextId = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1
  let clock = Date.now()

  function nextTs() {
    clock += 7
    return new Date(clock)
  }

  function matchValue(actual, cond) {
    if (cond !== null && typeof cond === 'object' && typeof cond.type === 'string' && '_value' in cond) {
      const raw = cond._value
      switch (cond.type) {
        case 'in':
          return Array.isArray(raw) && raw.some(v => v === actual)
        case 'like':
        case 'ilike': {
          const kw = String(raw).replace(/%/g, '').toLowerCase()
          return String(actual === undefined || actual === null ? '' : actual).toLowerCase().includes(kw)
        }
        case 'not':
          return !matchValue(actual, raw)
        case 'equal':
          return actual === raw
        default:
          return actual === cond
      }
    }
    if (cond === null) return actual === null || actual === undefined
    return actual === cond
  }

  function matchWhere(row, where) {
    if (!where) return true
    if (Array.isArray(where)) return where.some(w => matchWhere(row, w))
    for (const [k, cond] of Object.entries(where)) {
      if (cond === undefined) continue
      if (!matchValue(row[k], cond)) return false
    }
    return true
  }

  function applyQuery(opts = {}) {
    let list = rows.filter(r => matchWhere(r, opts.where))
    if (opts.order && typeof opts.order === 'object') {
      const keys = Object.keys(opts.order)
      list = [...list].sort((a, b) => {
        for (const k of keys) {
          const av = a[k]
          const bv = b[k]
          if (av === bv) continue
          if (av === undefined || av === null) return 1
          if (bv === undefined || bv === null) return -1
          const dir = String(opts.order[k]).toUpperCase() === 'DESC' ? -1 : 1
          return (av > bv ? 1 : -1) * dir
        }
        return 0
      })
    }
    const total = list.length
    const skip = opts.skip !== undefined && opts.skip !== null ? opts.skip : 0
    const sliced = opts.take !== undefined && opts.take !== null ? list.slice(skip, skip + opts.take) : list.slice(skip)
    return { sliced: sliced.map(clone), total }
  }

  return {
    _rows: rows,
    async save(entity) {
      const copy = clone(entity)
      if (!copy.id) {
        copy.id = nextId++
        entity.id = copy.id
      } else {
        nextId = Math.max(nextId, Number(copy.id) + 1)
      }
      const now = nextTs()
      const existingIdx = rows.findIndex(r => r.id === copy.id)
      if (existingIdx >= 0) {
        copy.createTime = copy.createTime || rows[existingIdx].createTime || now
        copy.updateTime = now
        rows[existingIdx] = copy
      } else {
        copy.createTime = copy.createTime || now
        copy.updateTime = copy.updateTime || copy.createTime
        rows.push(copy)
      }
      return clone(rows.find(r => r.id === copy.id))
    },
    create(obj) {
      return clone(obj || {})
    },
    async findOne(opts = {}) {
      const found = rows.find(r => matchWhere(r, opts.where))
      return found ? clone(found) : null
    },
    async find(opts = {}) {
      return applyQuery(opts).sliced
    },
    async findAndCount(opts = {}) {
      const { sliced, total } = applyQuery(opts)
      return [sliced, total]
    },
    async update(criteria, patch) {
      let affected = 0
      for (const row of rows) {
        const matched = (typeof criteria === 'number' || typeof criteria === 'string')
          ? String(row.id) === String(criteria)
          : matchWhere(row, criteria)
        if (matched) {
          Object.assign(row, clone(patch))
          if (!Object.prototype.hasOwnProperty.call(patch, 'updateTime')) row.updateTime = nextTs()
          affected++
        }
      }
      return { affected }
    },
  }
}

function createFakeRedis() {
  const store = new Map()
  return {
    store,
    async set(key, value) {
      store.set(key, clone(value))
      return 'OK'
    },
    async get(key) {
      return store.has(key) ? clone(store.get(key)) : null
    },
    async setNx(key, value) {
      if (store.has(key)) return false
      store.set(key, clone(value))
      return true
    },
    async del(key) {
      return store.delete(key) ? 1 : 0
    },
  }
}

function createFakeAuth(adminIds = [99]) {
  const set = new Set(adminIds)
  return {
    set,
    async isAdmin(uid) {
      return set.has(Number(uid))
    },
  }
}

function createFakeRecordService() {
  const recordService = {
    taskCalls: [],
    statusCalls: [],
    accessCalls: [],
    failRecordTask: false,
    async recordTask(...args) {
      recordService.taskCalls.push(args)
      if (recordService.failRecordTask) throw new Error('record task boom')
    },
    async updateTaskStatus(...args) {
      recordService.statusCalls.push(args)
    },
    async recordAccess(...args) {
      recordService.accessCalls.push(args)
    },
    async recordQuery() {},
    async recordExport() {},
  }
  return recordService
}

function createFakeQueue() {
  const queue = {
    jobs: [],
    async add(name, data, opts) {
      queue.jobs.push({ name, data, opts })
      return { id: opts && opts.jobId }
    },
  }
  return queue
}

async function assertBizReject(promiseOrFn, pattern) {
  await assert.rejects(promiseOrFn, err => {
    assert.ok(err instanceof BusinessException, `期望 BusinessException，实际为 ${err && err.constructor && err.constructor.name}: ${err && err.message}`)
    if (pattern) assert.match(err.message, pattern)
    return true
  })
}

function assertBizThrow(fn, pattern) {
  assert.throws(fn, err => {
    assert.ok(err instanceof BusinessException, `期望 BusinessException，实际为 ${err && err.message}`)
    if (pattern) assert.match(err.message, pattern)
    return true
  })
}

function makeRule(city = 'BJ_target') {
  return {
    appId: 'app1',
    conditionGroups: [{
      logic: 'AND',
      conditions: [{
        type: 'PROPERTY',
        filter: {
          propertyName: 'city',
          propertyType: 'string',
          compareType: 'EQUAL',
          propertyValue: city,
        },
      }],
    }],
  }
}

function makeFutureBehaviorRule() {
  return {
    conditionGroups: [{
      logic: 'AND',
      conditions: [{
        type: 'BEHAVIOR',
        eventName: 'purchase',
        aggregator: 'DID',
        timeRange: ['2099-01-01', '2099-01-02'],
      }],
    }],
  }
}

const userA = { userId: 1, username: 'alice', nickname: 'Alice' }
const userB = { userId: 2, username: 'bob', nickname: 'Bob' }
const adminUser = { userId: 99, username: 'admin', nickname: 'Admin' }

const defaultUserMeta = [
  { propertyName: 'user_id', propertyType: 'string', isBuiltin: true },
  { propertyName: 'city', propertyType: 'string' },
  { propertyName: 'age', propertyType: 'number' },
  { propertyName: 'fail_prop', propertyType: 'string' },
]
const defaultEventMeta = [{ propertyName: 'channel', propertyType: 'string' }]

function makeMetadataStub(userMeta = defaultUserMeta, eventMeta = defaultEventMeta) {
  return {
    async getUserMetaList() {
      return clone(userMeta)
    },
    async getEventMetaList() {
      return clone(eventMeta)
    },
  }
}

function makeSegmentEnv(initialSegments = [], opts = {}) {
  const segmentRepo = createFakeRepo(initialSegments)
  const redis = createFakeRedis()
  const auth = createFakeAuth(opts.adminIds || [99])
  const metadataService = makeMetadataStub(opts.userMeta, opts.eventMeta)
  const ch = {
    ddlCalls: [],
    queryCalls: [],
    countValue: opts.countValue || '123',
    failInsert: Boolean(opts.failInsert),
    async executeDDL(sql, params, settings) {
      ch.ddlCalls.push({ sql, params: clone(params), settings: clone(settings) })
      if (ch.failInsert && sql.startsWith('INSERT INTO probe_x.user_portrait_segment_members')) {
        throw new Error('CH insert failed')
      }
      return {}
    },
    async query(sql, params, settings) {
      ch.queryCalls.push({ sql, params: clone(params), settings })
      if (sql.includes('count()')) return [{ cnt: ch.countValue }]
      return []
    },
  }
  const service = new UserPortraitSegmentService(segmentRepo, ch, redis, auth, metadataService)
  return { segmentRepo, redis, auth, metadataService, ch, service }
}

function makeAudienceEnv(opts = {}) {
  const segmentRepo = createFakeRepo(opts.segments || [])
  const metadataService = opts.metadataService || makeMetadataStub()
  const auth = createFakeAuth(opts.adminIds || [99])
  const ch = {
    queryCalls: [],
    handler: opts.queryHandler || (async sql => (sql.includes('cityHash64') ? [{ cnt: '12' }] : [{ cnt: '40' }])),
    async query(sql, params, settings) {
      ch.queryCalls.push({ sql, params: clone(params), settings })
      return ch.handler(sql, params || {}, settings)
    },
  }
  const service = new UserPortraitAudienceService(ch, metadataService, segmentRepo, auth)
  return { ch, segmentRepo, metadataService, auth, service }
}

function assertAllSqlParamsBound(sql, params) {
  const seen = new Set()
  for (const m of String(sql).matchAll(/\{([a-zA-Z0-9_]+):[^}]+\}/g)) {
    seen.add(m[1])
    assert.ok(
      Object.prototype.hasOwnProperty.call(params || {}, m[1]),
      `SQL 占位符 ${m[1]} 未在 params 中绑定（疑似 session 命名空间冲突）: ${sql.slice(0, 200)}`,
    )
  }
  for (const key of Object.keys(params || {})) {
    assert.ok(seen.has(key), `params 存在 SQL 未引用的多余参数 ${key}（未做精确 pickUsedParams）`)
  }
}

function makeWorkbookFixture(tgiEnabled = true) {
  return {
    queryId: 'q-fixture-1',
    updateTime: '2026-12-22T08:00:00.000Z',
    appId: 'app1',
    dataEndDate: '2026-12-21',
    profileAsOf: '2026-12-20',
    sampleRate: 1,
    tgiEnabled,
    crowdSummaries: [
      {
        crowdId: 'target',
        name: '目标人群',
        role: 'TARGET',
        source: { type: 'RULE', rule: makeRule('BJ_target') },
        totalUsers: 100,
        sampledUsers: 100,
      },
      {
        crowdId: 'comparison_0',
        name: '对比人群1',
        role: 'COMPARISON',
        source: { type: 'SEGMENT', segmentId: 'seg-1' },
        totalUsers: 80,
        sampledUsers: 80,
        warning: '使用历史快照',
      },
    ],
    results: [
      {
        dimensionId: 'd_city',
        kind: 'PROPERTY',
        title: '城市',
        buckets: [{ key: 's_A', label: 'A', kind: 'VALUE', sortOrder: 0 }],
        series: [
          { crowdId: 'target', name: '目标人群', role: 'TARGET', totalUsers: 100, sampledUsers: 100, denominator: 100, values: { s_A: { count: 30, ratio: 0.3, tgi: 120 } } },
          { crowdId: 'comparison_0', name: '对比人群1', role: 'COMPARISON', totalUsers: 80, sampledUsers: 80, denominator: 80, values: { s_A: { count: 10, ratio: 0.125, tgi: 50 } } },
        ],
        baselineSummary: { denominator: 200, values: { s_A: { count: 50, ratio: 0.25, tgi: null } } },
        ratioBaseLabel: '',
        ratiosMayExceedTotal: false,
        bucketsTruncated: false,
      },
      {
        dimensionId: 'd_cross',
        kind: 'CROSS',
        title: '城市×渠道',
        buckets: [],
        rowBuckets: [
          { key: 'r1', label: 'R1', kind: 'VALUE', sortOrder: 0 },
          { key: 'r2', label: 'R2', kind: 'VALUE', sortOrder: 1 },
        ],
        columnBuckets: [
          { key: 'c1', label: 'C1', kind: 'VALUE', sortOrder: 0 },
          { key: 'c2', label: 'C2', kind: 'VALUE', sortOrder: 1 },
        ],
        series: [
          {
            crowdId: 'target',
            name: '目标人群',
            role: 'TARGET',
            totalUsers: 100,
            sampledUsers: 100,
            denominator: 100,
            values: {},
            cellValues: {
              'r1::c1': { count: 10, ratio: 0.1, tgi: 50 },
              'r1::c2': { count: 20, ratio: 0.2, tgi: 100 },
              'r2::c1': { count: 30, ratio: 0.3, tgi: 150 },
              'r2::c2': { count: 40, ratio: 0.4, tgi: 200 },
            },
          },
        ],
        ratioBaseLabel: '',
        ratiosMayExceedTotal: false,
        bucketsTruncated: false,
      },
      {
        dimensionId: 'd_beh',
        kind: 'BEHAVIOR',
        title: '购买渠道触达',
        buckets: [{ key: 'b_X', label: 'X', kind: 'VALUE', sortOrder: 0 }],
        series: [
          { crowdId: 'target', name: '目标人群', role: 'TARGET', totalUsers: 100, sampledUsers: 100, denominator: 100, values: { b_X: { count: 20, ratio: 0.2, tgi: null } } },
        ],
        ratioBaseLabel: '目标人群占比',
        ratiosMayExceedTotal: true,
        bucketsTruncated: false,
      },
      {
        dimensionId: 'd_err',
        kind: 'PROPERTY',
        title: '失败维度',
        buckets: [],
        series: [],
        ratioBaseLabel: '',
        ratiosMayExceedTotal: false,
        bucketsTruncated: false,
        error: '维度失败',
      },
    ],
  }
}

// ---------- A. mapWithConcurrency 与权限纯函数 ----------

test('A1. mapWithConcurrency 限制并发、保持结果顺序、处理空数组与非法 limit', async () => {
  let active = 0
  let peak = 0
  const result = await mapWithConcurrency([1, 2, 3, 4, 5, 6], 2, async n => {
    active++
    peak = Math.max(peak, active)
    await new Promise(r => setTimeout(r, (7 - n) * 3))
    active--
    return n * 10
  })
  assert.deepEqual(result, [10, 20, 30, 40, 50, 60])
  assert.ok(peak <= 2, `并发峰值 ${peak} 不应超过 2`)
  assert.ok(peak >= 2, `应真实并发执行，实际峰值 ${peak}`)
  assert.deepEqual(await mapWithConcurrency([], 3, async x => x), [])
  await assert.rejects(mapWithConcurrency([1], 0, async x => x))
  await assert.rejects(mapWithConcurrency([1], -1, async x => x))
})

test('A2. canViewOwnedResource / canEditOwnedResource 权限矩阵', () => {
  const pub = { scope: 'PUBLIC', creatorId: 1 }
  const priv = { scope: 'PERSONAL', creatorId: 1 }
  assert.equal(canViewOwnedResource(pub, userB, false), true)
  assert.equal(canEditOwnedResource(pub, userB, false), false)
  assert.equal(canViewOwnedResource(priv, userB, false), false)
  assert.equal(canEditOwnedResource(priv, userB, false), false)
  assert.equal(canViewOwnedResource(priv, userA, false), true)
  assert.equal(canEditOwnedResource(priv, userA, false), true)
  assert.equal(canViewOwnedResource(priv, adminUser, true), true)
  assert.equal(canEditOwnedResource(priv, adminUser, true), true)
  assert.equal(canViewOwnedResource(pub, adminUser, true), true)
  assert.equal(canEditOwnedResource(pub, adminUser, true), true)
  const anon = { username: 'anonymous' }
  assert.equal(canViewOwnedResource({ scope: 'PERSONAL', creatorId: 0 }, anon, false), false)
  assert.equal(canEditOwnedResource({ creatorId: 0 }, anon, false), false)
  assert.equal(canViewOwnedResource({ scope: 'PUBLIC', creatorId: 0 }, anon, false), true)
  assert.equal(canEditOwnedResource({ creatorId: 0 }, anon, false), false)
  assert.equal(canViewOwnedResource({ scope: 'PERSONAL' }, anon, false), false)
  assert.equal(canEditOwnedResource({}, anon, false), false)
})

test('A3. normalizePage 与 validateNameAndScope 边界', () => {
  assert.deepEqual(normalizePage(undefined, undefined), { page: 1, pageSize: 20 })
  assert.deepEqual(normalizePage(0, 500), { page: 1, pageSize: 100 })
  assert.deepEqual(normalizePage(NaN, 1.5, 50), { page: 1, pageSize: 20 })
  assert.deepEqual(normalizePage(2.5, 1000, 100), { page: 1, pageSize: 100 })
  assert.deepEqual(normalizePage(3, 50, 100), { page: 3, pageSize: 50 })
  assert.deepEqual(validateNameAndScope('  测试分群  '), { name: '测试分群', scope: 'PERSONAL' })
  assert.deepEqual(validateNameAndScope('公开分群', 'PUBLIC'), { name: '公开分群', scope: 'PUBLIC' })
  assertBizThrow(() => validateNameAndScope(''), /名称/)
  assertBizThrow(() => validateNameAndScope('    '), /名称/)
  assertBizThrow(() => validateNameAndScope('a'.repeat(201)), /名称/)
  assertBizThrow(() => validateNameAndScope(123), /名称/)
  assertBizThrow(() => validateNameAndScope('合法名', 'TEAM'), /可见范围/)
})

// ---------- B. Segment 服务 ----------

test('B1. segment create 成功：同步写入 ruleJson 与 snapshotId、totalUsers 转换、释放锁、DDL 参数正确', async () => {
  const env = makeSegmentEnv()
  const rule = makeRule('杭州')
  const item = await env.service.create({ name: '  杭州用户  ', description: '描述', rule }, userA)
  assert.equal(item.status, 'READY')
  assert.equal(item.totalUsers, 123)
  assert.equal(typeof item.segmentId, 'string')
  assert.ok(item.segmentId.length > 0)
  assert.equal(typeof item.snapshotId, 'string')
  assert.ok(item.snapshotId.length > 0)
  assert.equal(item.name, '杭州用户')
  assert.deepEqual(item.rule, rule)
  assert.equal(item.scope, 'PERSONAL')
  assert.equal(item.creatorId, 1)
  assert.equal(item.creatorName, 'Alice')
  assert.match(item.dataEndDate, /^\d{4}-\d{2}-\d{2}$/)

  assert.equal(env.segmentRepo._rows.length, 1)
  const row = env.segmentRepo._rows[0]
  assert.deepEqual(row.ruleJson, rule)
  assert.equal(row.snapshotId, item.snapshotId)
  assert.equal(row.status, 'READY')

  const insertCall = env.ch.ddlCalls.find(c => c.sql.includes('INSERT INTO probe_x.user_portrait_segment_members'))
  assert.ok(insertCall, '应执行成员 INSERT DDL')
  assert.equal(insertCall.settings?.max_execution_time, 180, '分群物化 INSERT 应带 max_execution_time=180')
  const paramVals = Object.values(insertCall.params || {})
  assert.ok(paramVals.includes(item.segmentId), 'INSERT params 包含 segmentId')
  assert.ok(paramVals.includes(item.snapshotId), 'INSERT params 包含 snapshotId')
  assertAllSqlParamsBound(insertCall.sql, insertCall.params)

  assert.equal(env.redis.store.has(`user-portrait-segment:lock:${item.segmentId}`), false, '锁已释放')
})

test('B1b. segment create 单次 update 原子提交指针/状态且先锁后存、锁释放后读详情', async () => {
  const env = makeSegmentEnv()
  const events = []
  const origSetNx = env.redis.setNx.bind(env.redis)
  env.redis.setNx = async (...args) => {
    events.push('setNx')
    return origSetNx(...args)
  }
  const origSave = env.segmentRepo.save.bind(env.segmentRepo)
  env.segmentRepo.save = async entity => {
    events.push('save')
    assert.equal(entity.status, 'CALCULATING')
    assert.equal(entity.snapshotId, null)
    return origSave(entity)
  }
  const updateCalls = []
  const origUpdate = env.segmentRepo.update.bind(env.segmentRepo)
  env.segmentRepo.update = async (id, patch) => {
    events.push('update')
    updateCalls.push(patch)
    return origUpdate(id, patch)
  }
  const origDel = env.redis.del.bind(env.redis)
  env.redis.del = async key => {
    events.push('del')
    return origDel(key)
  }
  const origFindOne = env.segmentRepo.findOne.bind(env.segmentRepo)
  env.segmentRepo.findOne = async opts => {
    events.push('findOne')
    return origFindOne(opts)
  }

  const rule = makeRule('先锁后存')
  const item = await env.service.create({ name: '原子分群', description: '  有效描述  ', rule }, userA)
  assert.equal(item.description, '有效描述')
  assert.equal(events[0], 'setNx', '必须先抢 Redis 锁再写 MySQL')
  assert.equal(events[1], 'save')
  assert.equal(updateCalls.length, 1, 'create 成功路径应恰好一次 MySQL update 提交指针与状态')
  assert.equal(updateCalls[0].snapshotId, item.snapshotId)
  assert.equal(updateCalls[0].status, 'READY')
  assert.equal(updateCalls[0].totalUsers, 123)
  assert.deepEqual(updateCalls[0].ruleJson, rule)
  assert.equal(updateCalls[0].lastError, null)
  const delIdx = events.indexOf('del')
  const detailFindIdx = events.indexOf('findOne')
  assert.ok(delIdx > 0 && detailFindIdx > delIdx, 'detail 读取应在锁释放之后')

  const nullDescItem = await env.service.create({ name: '空描述分群', description: '   ', rule }, userA)
  assert.equal(nullDescItem.description, null)
})

test('B2. segment create 非法规则（未来行为日期）在写 MySQL 前抛 BusinessException 且无脏数据', async () => {
  const env = makeSegmentEnv()
  await assertBizReject(env.service.create({ name: '未来规则', rule: makeFutureBehaviorRule() }, userA), /昨天/)
  assert.equal(env.segmentRepo._rows.length, 0, 'MySQL 不应插入脏分群记录')
  assert.equal(env.ch.ddlCalls.length, 0, '不应执行 CH INSERT')
  assert.equal(env.redis.store.size, 0, '不应残留锁')
})

test('B3. segment create 物化失败标记 FAILED 并清理孤儿快照、释放锁', async () => {
  const env = makeSegmentEnv([], { failInsert: true })
  await assertBizReject(env.service.create({ name: '失败分群', rule: makeRule() }, userA), /CH insert failed/)
  assert.equal(env.segmentRepo._rows.length, 1)
  const row = env.segmentRepo._rows[0]
  assert.equal(row.status, 'FAILED')
  assert.equal(row.snapshotId, null)
  assert.match(row.lastError, /CH insert failed/)

  const failedInsert = env.ch.ddlCalls.find(c => c.sql.startsWith('INSERT INTO'))
  const failedSnap = Object.entries(failedInsert.params || {}).find(([k]) => k.startsWith('snapshot_id'))[1]
  assert.ok(failedSnap)
  const cleanup = env.ch.ddlCalls.find(c => c.sql.includes('DELETE') && Object.values(c.params || {}).includes(failedSnap))
  assert.ok(cleanup, '应对失败 snapshotId 发起孤儿成员清理 DELETE')
  assert.equal(env.redis.store.has(`user-portrait-segment:lock:${row.segmentId}`), false)
})

test('B4. segment update 只改名称/范围/描述不触碰快照与成员，非法 description 拒绝', async () => {
  const rule = makeRule('OLD')
  const seed = {
    segmentId: 'seg-basic',
    name: '原名',
    description: null,
    ruleJson: rule,
    scope: 'PERSONAL',
    status: 'READY',
    totalUsers: 50,
    snapshotId: 'snap-1',
    creatorId: 1,
    creatorName: 'Alice',
    isDeleted: false,
  }
  const env = makeSegmentEnv([seed])
  const item = await env.service.update({ segmentId: 'seg-basic', name: '新名', scope: 'PUBLIC', description: '新描述' }, userA)
  assert.equal(item.name, '新名')
  assert.equal(item.scope, 'PUBLIC')
  assert.equal(item.description, '新描述')
  assert.equal(item.snapshotId, 'snap-1')
  assert.equal(item.totalUsers, 50)
  assert.deepEqual(item.rule, rule)
  assert.equal(env.ch.ddlCalls.length, 0)
  assert.equal(env.ch.queryCalls.length, 0)
  assert.equal(env.segmentRepo._rows[0].ruleJson && JSON.stringify(env.segmentRepo._rows[0].ruleJson), JSON.stringify(rule))

  await assertBizReject(env.service.update({ segmentId: 'seg-basic', description: 123 }, userA), /描述/)
  await assertBizReject(env.service.update({ segmentId: 'seg-basic', name: ' ' }, userA), /名称/)
  await assertBizReject(env.service.update({ segmentId: 'seg-basic', scope: 'ALL' }, userA), /范围/)
})

test('B5. segment update 改规则成功：ruleJson 与新 snapshotId 单次原子切换并清理旧快照', async () => {
  const oldRule = makeRule('OLD_CITY')
  const newRule = makeRule('NEW_CITY')
  const env = makeSegmentEnv([{
    segmentId: 'seg-upd',
    name: '分群',
    ruleJson: oldRule,
    scope: 'PERSONAL',
    status: 'READY',
    totalUsers: 10,
    snapshotId: 'old-snap',
    creatorId: 1,
    creatorName: 'Alice',
    isDeleted: false,
  }], { countValue: '99' })
  env.ch.countValue = '99'
  const item = await env.service.update({ segmentId: 'seg-upd', rule: newRule }, userA)
  assert.notEqual(item.snapshotId, 'old-snap')
  assert.equal(item.totalUsers, 99)
  assert.deepEqual(item.rule, newRule)
  assert.equal(item.status, 'READY')

  const row = env.segmentRepo._rows[0]
  assert.equal(row.snapshotId, item.snapshotId)
  assert.deepEqual(row.ruleJson, newRule)
  assert.equal(row.totalUsers, 99)
  assert.equal(row.status, 'READY')

  const cleanupOld = env.ch.ddlCalls.find(c => c.sql.includes('DELETE') && Object.values(c.params || {}).includes('old-snap'))
  assert.ok(cleanupOld, '成功后应清理旧快照 old-snap 成员')
  assert.equal(env.redis.store.has('user-portrait-segment:lock:seg-upd'), false)
})

test('B6. segment update 改规则物化失败：保留旧 snapshotId、旧 ruleJson 与旧 totalUsers', async () => {
  const oldRule = makeRule('OLD_CITY')
  const newRule = makeRule('NEW_CITY')
  const env = makeSegmentEnv([{
    segmentId: 'seg-upd-fail',
    name: '分群',
    ruleJson: oldRule,
    scope: 'PERSONAL',
    status: 'READY',
    totalUsers: 10,
    snapshotId: 'old-snap',
    creatorId: 1,
    creatorName: 'Alice',
    isDeleted: false,
  }], { failInsert: true })
  await assertBizReject(env.service.update({ segmentId: 'seg-upd-fail', rule: newRule }, userA), /CH insert failed/)

  const row = env.segmentRepo._rows[0]
  assert.equal(row.snapshotId, 'old-snap')
  assert.deepEqual(row.ruleJson, oldRule)
  assert.equal(row.totalUsers, 10)
  assert.equal(row.status, 'FAILED', '有旧快照失败也应写 FAILED 供引用侧产生 warning')
  assert.match(row.lastError, /CH insert failed/)
  assert.equal(env.redis.store.has('user-portrait-segment:lock:seg-upd-fail'), false)
  assert.ok(!env.ch.ddlCalls.some(c => c.sql.includes('DELETE') && Object.values(c.params || {}).includes('old-snap')), '失败时绝不清理旧快照成员')

  // FAILED 但保留旧 snapshotId 的分群仍可用于画像并返回 warning
  const audEnv = makeAudienceEnv({ segments: [row] })
  const resolved = audEnv.service.resolveSourceUserSet(
    { type: 'SEGMENT', segmentId: 'seg-upd-fail' },
    { sampleRate: 1 },
    { params: {}, seq: 0 },
    { userMetaMap: new Map(), eventMetaMap: new Map(), segmentMap: new Map([[row.segmentId, row]]), isAdmin: false, user: userA },
  )
  assert.ok(typeof resolved.warning === 'string' && resolved.warning.length > 0, 'FAILED 有旧快照分群引用应返回非空 warning')
  assert.match(resolved.warning, /最近一次可用/)
  assert.ok(resolved.userSetSql.includes('user_portrait_segment_members'))

  // 规则预检查失败：不插 CH、不拿锁、不改库
  env.ch.ddlCalls.length = 0
  await assertBizReject(env.service.update({ segmentId: 'seg-upd-fail', rule: makeFutureBehaviorRule() }, userA))
  assert.equal(env.ch.ddlCalls.length, 0)
  assert.deepEqual(env.segmentRepo._rows[0].ruleJson, oldRule)
})

test('B7. segment refresh 锁被占用时抛「正在计算」且不执行 DDL、不释放他人锁', async () => {
  const env = makeSegmentEnv([{
    segmentId: 'seg-refresh-lock',
    name: '分群',
    ruleJson: makeRule(),
    status: 'READY',
    snapshotId: 'snap-1',
    totalUsers: 42,
    creatorId: 1,
    isDeleted: false,
  }])
  const lockKey = 'user-portrait-segment:lock:seg-refresh-lock'
  await env.redis.setNx(lockKey, 'other-holder', 300)
  await assertBizReject(env.service.refresh({ segmentId: 'seg-refresh-lock' }, userA), /正在计算/)
  assert.equal(env.ch.ddlCalls.length, 0)
  assert.equal(env.ch.queryCalls.length, 0)
  assert.equal(await env.redis.get(lockKey), 'other-holder')
})

test('B8. segment refresh 失败保留旧快照与人数；成功切换新 snapshotId 且校验 profileAsOf', async () => {
  const rule = makeRule('刷新城市')
  const seed = [{
    segmentId: 'seg-ref',
    name: '分群',
    ruleJson: rule,
    status: 'READY',
    snapshotId: 'snap-old',
    totalUsers: 42,
    creatorId: 1,
    creatorName: 'Alice',
    isDeleted: false,
  }]
  const failEnv = makeSegmentEnv(seed, { failInsert: true })
  await assertBizReject(failEnv.service.refresh({ segmentId: 'seg-ref' }, userA), /CH insert failed/)
  assert.equal(failEnv.segmentRepo._rows[0].snapshotId, 'snap-old')
  assert.equal(failEnv.segmentRepo._rows[0].totalUsers, 42)
  assert.equal(failEnv.segmentRepo._rows[0].status, 'FAILED')
  assert.ok(!failEnv.ch.ddlCalls.some(c => c.sql.includes('DELETE') && Object.values(c.params || {}).includes('snap-old')), 'refresh 失败不清理旧快照')
  assert.equal(failEnv.redis.store.has('user-portrait-segment:lock:seg-ref'), false)

  const okEnv = makeSegmentEnv(seed, { countValue: '77' })
  const item = await okEnv.service.refresh({ segmentId: 'seg-ref', profileAsOf: '2026-12-15' }, userA)
  assert.notEqual(item.snapshotId, 'snap-old')
  assert.equal(item.totalUsers, 77)
  assert.equal(item.status, 'READY')
  assert.equal(item.rule.profileAsOf, '2026-12-15')
  const insCall = okEnv.ch.ddlCalls.find(c => c.sql.startsWith('INSERT INTO'))
  assert.ok(Object.values(insCall.params).includes('2026-12-16 00:00:00.000'), '显式 profileAsOf 应作为物化快照截止日次日零点传入 SQL 参数')
  assert.equal(okEnv.segmentRepo._rows[0].ruleJson.profileAsOf, '2026-12-15', '成功 refresh 应回写 ruleJson.profileAsOf')

  // 显式 profileAsOf 覆盖 rule 内已有 profileAsOf；未传时沿用 rule.profileAsOf
  const overrideSeed = [{ ...seed[0], ruleJson: { ...rule, profileAsOf: '2026-12-01' } }]
  const overrideEnv = makeSegmentEnv(overrideSeed, { countValue: '88' })
  const overrideItem = await overrideEnv.service.refresh({ segmentId: 'seg-ref', profileAsOf: '2026-12-15' }, userA)
  assert.equal(overrideItem.rule.profileAsOf, '2026-12-15')
  const overrideIns = overrideEnv.ch.ddlCalls.find(c => c.sql.startsWith('INSERT INTO'))
  assert.ok(Object.values(overrideIns.params).includes('2026-12-16 00:00:00.000'))
  assert.ok(!Object.values(overrideIns.params).includes('2026-12-02 00:00:00.000'), '不得残留旧 rule.profileAsOf 的快照参数')

  const keepEnv = makeSegmentEnv(overrideSeed, { countValue: '89' })
  const keepItem = await keepEnv.service.refresh({ segmentId: 'seg-ref' }, userA)
  assert.equal(keepItem.rule.profileAsOf, '2026-12-01')
  const keepIns = keepEnv.ch.ddlCalls.find(c => c.sql.startsWith('INSERT INTO'))
  assert.ok(Object.values(keepIns.params).includes('2026-12-02 00:00:00.000'))

  await assertBizReject(okEnv.service.refresh({ segmentId: 'seg-ref', profileAsOf: 'not-a-date' }, userA), /profileAsOf/)
})

test('B9. segment list 过滤、keyword、分页、scope 校验、appId 精确过滤与 admin 可见性', async () => {
  const rows = [
    { segmentId: 's1', name: '公开甲', appId: 'app-1', scope: 'PUBLIC', creatorId: 21, isDeleted: false, status: 'READY', ruleJson: {}, totalUsers: 1, updateTime: new Date('2026-12-01T00:00:00Z') },
    { segmentId: 's2', name: '公开乙-特定词', appId: 'app-2', scope: 'PUBLIC', creatorId: 22, isDeleted: false, status: 'READY', ruleJson: {}, totalUsers: 2, updateTime: new Date('2026-12-02T00:00:00Z') },
    { segmentId: 's3', name: '公开丙', appId: null, scope: 'PUBLIC', creatorId: 23, isDeleted: false, status: 'READY', ruleJson: {}, totalUsers: 3, updateTime: new Date('2026-12-03T00:00:00Z') },
    { segmentId: 's4', name: '他人私有一', appId: 'app-1', scope: 'PERSONAL', creatorId: 31, isDeleted: false, status: 'READY', ruleJson: {}, totalUsers: 4, updateTime: new Date('2026-12-04T00:00:00Z') },
    { segmentId: 's5', name: '他人私有特定词二', appId: 'app-2', scope: 'PERSONAL', creatorId: 32, isDeleted: false, status: 'READY', ruleJson: {}, totalUsers: 5, updateTime: new Date('2026-12-05T00:00:00Z') },
    { segmentId: 's6', name: '我的个人特定词', appId: 'app-1', scope: 'PERSONAL', creatorId: 1, isDeleted: false, status: 'READY', ruleJson: {}, totalUsers: 6, updateTime: new Date('2026-12-06T00:00:00Z') },
    { segmentId: 's7', name: '我的已删公开', appId: 'app-1', scope: 'PUBLIC', creatorId: 1, isDeleted: true, status: 'READY', ruleJson: {}, totalUsers: 7, updateTime: new Date('2026-12-07T00:00:00Z') },
  ]
  const env = makeSegmentEnv(rows)
  const all = await env.service.list({}, userA)
  assert.equal(all.total, 4)
  assert.deepEqual(all.list.map(i => i.segmentId).sort(), ['s1', 's2', 's3', 's6'])
  assert.equal(all.page, 1)
  assert.equal(all.pageSize, 20)

  const personal = await env.service.list({ scope: 'PERSONAL' }, userA)
  assert.equal(personal.total, 1)
  assert.deepEqual(personal.list.map(i => i.segmentId), ['s6'])

  const pubList = await env.service.list({ scope: 'PUBLIC' }, userA)
  assert.equal(pubList.total, 3)

  const kw = await env.service.list({ keyword: ' 特定词 ' }, userA)
  assert.equal(kw.total, 2)
  assert.deepEqual(kw.list.map(i => i.segmentId).sort(), ['s2', 's6'])

  const p1 = await env.service.list({ page: 1, pageSize: 2 }, userA)
  const p2 = await env.service.list({ page: 2, pageSize: 2 }, userA)
  assert.equal(p1.total, 4)
  assert.equal(p2.total, 4)
  assert.equal(p1.list.length, 2)
  assert.equal(p2.list.length, 2)
  const unionIds = new Set([...p1.list, ...p2.list].map(i => i.segmentId))
  assert.equal(unionIds.size, 4, '两页合并应覆盖 4 条且无重叠')

  await assertBizReject(env.service.list({ scope: 'TEAM' }, userA))

  const adminAll = await env.service.list({ scope: 'ALL' }, adminUser)
  assert.equal(adminAll.total, 6, 'admin 在 ALL 下可见所有未删除分群（含他人个人）')

  const app1List = await env.service.list({ appId: 'app-1' }, userA)
  assert.deepEqual(app1List.list.map(i => i.segmentId).sort(), ['s1', 's6'], 'appId=app-1 只返回严格匹配且可访问的分群（不含 appId=null 或 app-2）')
  const app1Trim = await env.service.list({ appId: '  app-1  ' }, userA)
  assert.deepEqual(app1Trim.list.map(i => i.segmentId).sort(), ['s1', 's6'])
  const app1Admin = await env.service.list({ appId: 'app-1' }, adminUser)
  assert.deepEqual(app1Admin.list.map(i => i.segmentId).sort(), ['s1', 's4', 's6'])
  const app1Kw = await env.service.list({ appId: 'app-1', keyword: '特定词' }, userA)
  assert.deepEqual(app1Kw.list.map(i => i.segmentId), ['s6'])
  const app2Personal = await env.service.list({ appId: 'app-2', scope: 'PERSONAL' }, userA)
  assert.equal(app2Personal.total, 0)
  await assertBizReject(env.service.list({ appId: '   ' }, userA), /appId/)
  await assertBizReject(env.service.list({ appId: 123 }, userA), /appId/)
})

test('B10. segment detail/delete 权限校验与软删除清理', async () => {
  const env = makeSegmentEnv([
    { segmentId: 'seg-priv', name: 'A私有', scope: 'PERSONAL', creatorId: 1, isDeleted: false, ruleJson: {} },
    { segmentId: 'seg-pub', name: 'A公开', scope: 'PUBLIC', creatorId: 1, isDeleted: false, ruleJson: {} },
  ])
  await assertBizReject(env.service.detail({ segmentId: 'seg-priv' }, userB), /无权限/)
  await assertBizReject(env.service.detail({ segmentId: 'missing' }, userA), /不存在/)
  await assertBizReject(env.service.delete({ segmentId: 'seg-pub' }, userB), /无权限/)
  assert.equal(env.segmentRepo._rows.find(r => r.segmentId === 'seg-pub').isDeleted, false)

  const delRes = await env.service.delete({ segmentId: 'seg-pub' }, adminUser)
  assert.deepEqual(delRes, { success: true })
  assert.equal(env.segmentRepo._rows.find(r => r.segmentId === 'seg-pub').isDeleted, true)
  const delDdl = env.ch.ddlCalls.find(c => c.sql.includes('DELETE') && Object.values(c.params || {}).includes('seg-pub'))
  assert.ok(delDdl, '删除分群应 best-effort 清理成员')
})

test('B11. CR-1 提交后网络超时 reject：重读确认指针已切到新快照时不误删新成员、不改 FAILED、释放锁并返回成功详情', async () => {
  // refresh 场景
  const refreshEnv = makeSegmentEnv([{
    segmentId: 'seg-cr1-refresh',
    name: '分群',
    ruleJson: makeRule(),
    scope: 'PERSONAL',
    status: 'READY',
    totalUsers: 10,
    snapshotId: 'snap-before',
    creatorId: 1,
    isDeleted: false,
  }], { countValue: '66' })
  const origRefreshUpdate = refreshEnv.segmentRepo.update.bind(refreshEnv.segmentRepo)
  refreshEnv.segmentRepo.update = async (criteria, patch) => {
    const res = await origRefreshUpdate(criteria, patch)
    if (patch && patch.snapshotId) throw new Error('network timeout after commit')
    return res
  }
  const refreshed = await refreshEnv.service.refresh({ segmentId: 'seg-cr1-refresh' }, userA)
  assert.equal(refreshed.status, 'READY')
  assert.equal(refreshed.snapshotId, refreshEnv.segmentRepo._rows[0].snapshotId)
  assert.notEqual(refreshed.snapshotId, 'snap-before')
  assert.equal(refreshed.totalUsers, 66)
  assert.ok(!refreshEnv.ch.ddlCalls.some(c => c.sql.includes('DELETE') && Object.values(c.params || {}).includes(refreshed.snapshotId)), 'CR-1: 绝不 DELETE 已生效的新 snapshotId 成员')
  assert.equal(refreshEnv.redis.store.has('user-portrait-segment:lock:seg-cr1-refresh'), false)

  // update 改规则场景
  const updEnv = makeSegmentEnv([{
    segmentId: 'seg-cr1-update',
    name: '分群',
    ruleJson: makeRule('OLD'),
    scope: 'PERSONAL',
    status: 'READY',
    totalUsers: 10,
    snapshotId: 'snap-before',
    creatorId: 1,
    isDeleted: false,
  }], { countValue: '88' })
  const origUpdUpdate = updEnv.segmentRepo.update.bind(updEnv.segmentRepo)
  updEnv.segmentRepo.update = async (criteria, patch) => {
    const res = await origUpdUpdate(criteria, patch)
    if (patch && patch.snapshotId) throw new Error('network timeout after commit')
    return res
  }
  const updated = await updEnv.service.update({ segmentId: 'seg-cr1-update', rule: makeRule('NEW') }, userA)
  assert.equal(updated.status, 'READY')
  assert.equal(updated.totalUsers, 88)
  assert.equal(updated.rule.conditionGroups[0].conditions[0].filter.propertyValue, 'NEW')
  assert.ok(!updEnv.ch.ddlCalls.some(c => c.sql.includes('DELETE') && Object.values(c.params || {}).includes(updated.snapshotId)), 'CR-1 update: 绝不 DELETE 新 snapshotId')
  assert.equal(updEnv.redis.store.has('user-portrait-segment:lock:seg-cr1-update'), false)

  // create 场景
  const createEnv = makeSegmentEnv([], { countValue: '55' })
  const origCreateUpdate = createEnv.segmentRepo.update.bind(createEnv.segmentRepo)
  createEnv.segmentRepo.update = async (criteria, patch) => {
    const res = await origCreateUpdate(criteria, patch)
    if (patch && patch.snapshotId) throw new Error('network timeout after commit')
    return res
  }
  const created = await createEnv.service.create({ name: 'CR1新建', rule: makeRule() }, userA)
  assert.equal(created.status, 'READY')
  assert.equal(created.totalUsers, 55)
  assert.ok(!createEnv.ch.ddlCalls.some(c => c.sql.includes('DELETE') && Object.values(c.params || {}).includes(created.snapshotId)), 'CR-1 create: 绝不 DELETE 新 snapshotId')
  assert.equal(createEnv.redis.store.has(`user-portrait-segment:lock:${created.segmentId}`), false)

  // 真实未提交失败且写 FAILED 状态时 update 再抛错也不阻断孤儿清理与解锁
  const failStateEnv = makeSegmentEnv([], { failInsert: true })
  const origFailUpd = failStateEnv.segmentRepo.update.bind(failStateEnv.segmentRepo)
  failStateEnv.segmentRepo.update = async (criteria, patch) => {
    if (patch && patch.status === 'FAILED') throw new Error('mysql status write down')
    return origFailUpd(criteria, patch)
  }
  await assertBizReject(failStateEnv.service.create({ name: '失败状态写失败', rule: makeRule() }, userA), /CH insert failed/)
  assert.equal(failStateEnv.ch.ddlCalls.some(c => c.sql.includes('DELETE')), true, '仍 best-effort 清理孤儿快照')
  assert.equal(failStateEnv.redis.store.size, 0, '锁仍释放')
})

test('B12. segment create Redis setNx 异常/未抢到锁不落 MySQL、不误删他人锁；非法 description 预检拒绝', async () => {
  const errEnv = makeSegmentEnv()
  errEnv.redis.setNx = async () => { throw new Error('redis connection refused') }
  await assertBizReject(errEnv.service.create({ name: 'Redis故障', rule: makeRule() }, userA))
  assert.equal(errEnv.segmentRepo._rows.length, 0, 'setNx 抛错不得留下 MySQL 行')
  assert.equal(errEnv.ch.ddlCalls.length, 0, 'setNx 抛错不应触碰 CH')
  assert.equal(errEnv.redis.store.size, 0)

  const busyEnv = makeSegmentEnv()
  const otherKey = 'user-portrait-segment:lock:other-holder-key'
  await busyEnv.redis.set(otherKey, 'someone-else-token')
  busyEnv.redis.setNx = async key => {
    await busyEnv.redis.set(key, 'new-attempt-token')
    return false
  }
  // 即使 setNx 内部意外写入返回 false 或他人已持锁，都不应 del 不属于自己的锁
  busyEnv.redis.setNx = async () => false
  await assertBizReject(busyEnv.service.create({ name: '锁被占', rule: makeRule() }, userA), /正在计算/)
  assert.equal(busyEnv.segmentRepo._rows.length, 0)
  assert.equal(busyEnv.ch.ddlCalls.length, 0)
  assert.equal(await busyEnv.redis.get(otherKey), 'someone-else-token')

  for (const badDesc of [123, 'x'.repeat(501), {}, ['a']]) {
    const descEnv = makeSegmentEnv()
    await assertBizReject(descEnv.service.create({ name: '坏描述', description: badDesc, rule: makeRule() }, userA), /描述/)
    assert.equal(descEnv.segmentRepo._rows.length, 0, 'description 非法不得写 MySQL')
    assert.equal(descEnv.ch.ddlCalls.length, 0, 'description 非法不得写 CH')
    assert.equal(descEnv.redis.store.size, 0, 'description 非法不得拿锁')
  }
})

// ---------- C. Audience estimate 与 queryUsers ----------

test('C1. audience estimate 拒绝 ALL 来源、非法 sampleRate/appId/profileAsOf', async () => {
  const { service, ch } = makeAudienceEnv()
  await assertBizReject(service.estimate({ source: { type: 'ALL' } }, userA), /指定规则或分群/)
  await assertBizReject(service.estimate({ source: { type: 'RULE', rule: makeRule() }, sampleRate: 0 }, userA), /抽样/)
  await assertBizReject(service.estimate({ source: { type: 'RULE', rule: makeRule() }, sampleRate: 1.5 }, userA), /抽样/)
  await assertBizReject(service.estimate({ source: { type: 'RULE', rule: makeRule() }, appId: '' }, userA))
  await assertBizReject(service.estimate({ source: { type: 'RULE', rule: makeRule() }, profileAsOf: '2026-02-30' }, userA), /profileAsOf/)
  assert.equal(ch.queryCalls.length, 0)
})

test('C2. audience estimate 按 sampleRate 查询次数与结果正确，分群快照权限/状态提示正确', async () => {
  const { service, ch } = makeAudienceEnv()
  const r1 = await service.estimate({ source: { type: 'RULE', rule: makeRule('BJ') } }, userA)
  assert.deepEqual(r1, { totalUsers: 40, sampledUsers: 40, sampleRate: 1 })
  assert.equal(ch.queryCalls.length, 1, 'sampleRate=1 只发 1 次 CH count')
  assert.ok(!ch.queryCalls[0].sql.includes('cityHash64'))
  assert.ok(Object.values(ch.queryCalls[0].params).includes('BJ'))
  assertAllSqlParamsBound(ch.queryCalls[0].sql, ch.queryCalls[0].params)

  ch.queryCalls.length = 0
  const r2 = await service.estimate({ source: { type: 'RULE', rule: makeRule('BJ') }, sampleRate: 0.5 }, userA)
  assert.deepEqual(r2, { totalUsers: 40, sampledUsers: 12, sampleRate: 0.5 })
  assert.equal(ch.queryCalls.length, 2)
  const sampledCall = ch.queryCalls.find(c => c.sql.includes('cityHash64'))
  const unsampledCall = ch.queryCalls.find(c => !c.sql.includes('cityHash64'))
  assert.ok(sampledCall && unsampledCall)
  assert.ok(Object.values(sampledCall.params).includes(5000), '抽样阈值参数应为 5000')

  // SEGMENT 来源：非 READY 但有旧快照可用 -> 允许并给 warning；无快照 -> 拒绝
  const segEnv = makeAudienceEnv({
    segments: [
      { segmentId: 'seg-stale', name: '重算分群', scope: 'PUBLIC', creatorId: 9, status: 'CALCULATING', snapshotId: 'snap-old', isDeleted: false },
      { segmentId: 'seg-nosnap', name: '无快照分群', scope: 'PUBLIC', creatorId: 9, status: 'FAILED', snapshotId: null, isDeleted: false },
    ],
  })
  const sessionSub = segEnv.service.resolveSourceUserSet(
    { type: 'SEGMENT', segmentId: 'seg-stale' },
    { sampleRate: 1 },
    { params: {}, seq: 0 },
    { userMetaMap: new Map(), eventMetaMap: new Map(), segmentMap: new Map(segEnv.segmentRepo._rows.map(s => [s.segmentId, s])), isAdmin: false, user: userB },
  )
  assert.match(sessionSub.userSetSql, /user_portrait_segment_members/)
  assert.match(sessionSub.warning || '', /最近一次可用成员快照/)
  const segEst = await segEnv.service.estimate({ source: { type: 'SEGMENT', segmentId: 'seg-stale' } }, userB)
  assert.deepEqual(segEst, { totalUsers: 40, sampledUsers: 40, sampleRate: 1 })
  await assertBizReject(segEnv.service.estimate({ source: { type: 'SEGMENT', segmentId: 'seg-nosnap' } }, userB), /快照/)
  await assertBizReject(segEnv.service.estimate({ source: { type: 'SEGMENT', segmentId: 'missing' } }, userB), /分群不存在/)
})

test('C3. audience queryUsers 截断 pageSize、保留 age=0 属性并在空页触发兜底 count', async () => {
  let callIdx = 0
  const { service, ch } = makeAudienceEnv({
    queryHandler: async (sql, params) => {
      callIdx++
      if (sql.includes('total_count')) {
        const offsetParam = Object.entries(params).find(([k]) => k.startsWith('page_offset'))
        const isPageBeyond = offsetParam && Number(offsetParam[1]) >= 100
        if (isPageBeyond) return []
        return [
          { user_id: 'u1', app_id: 'app1', web_site: 'web1', updated_at: '2026-12-20 10:00:00', profile_json: '{"province":"浙江","age":0}', total_count: '42' },
          { user_id: 'u2', app_id: 'app1', web_site: 'web1', updated_at: '', profile_json: 'not-a-json', total_count: '42' },
        ]
      }
      if (sql.trim().startsWith('SELECT count() AS cnt FROM (')) return [{ cnt: '42' }]
      return []
    },
  })

  const r = await service.queryUsers({ source: { type: 'RULE', rule: makeRule('BJ') }, pageSize: 500, page: 1 }, userA)
  assert.equal(r.pageSize, 100)
  assert.equal(r.total, 42)
  assert.equal(r.users.length, 2)
  assert.equal(r.users[0].userId, 'u1')
  assert.deepEqual(r.users[0].properties, { province: '浙江', age: 0 })
  assert.equal(r.users[0].properties.age, 0)
  assert.deepEqual(r.users[1].properties, {})

  const pageCall = ch.queryCalls.find(c => c.sql.includes('total_count'))
  assert.ok(Object.entries(pageCall.params).some(([k, v]) => k.startsWith('page_size') && v === 100), 'limit 参数值应为截断后的 100')
  assert.ok(!pageCall.sql.includes('max(updated_at) AS updated_at'), 'latestSub 不得把 max(updated_at) 别名为 updated_at（真实 CH 会替换进 argMax 元组导致聚合嵌套）')
  assert.ok(pageCall.sql.includes('max(updated_at) AS latest_updated_at'))
  assert.ok(pageCall.sql.includes("if(lu.profile_json = '', '', concat(formatDateTime(lu.latest_updated_at, '%Y-%m-%dT%H:%i:%s', 'Asia/Shanghai'), '+08:00')) AS updated_at"))
  assert.ok(!pageCall.sql.includes('toString(lu.latest_updated_at) AS updated_at'))

  const before = ch.queryCalls.length
  const r2 = await service.queryUsers({ source: { type: 'RULE', rule: makeRule('BJ') }, page: 5, pageSize: 100 }, userA)
  assert.equal(r2.total, 42)
  assert.deepEqual(r2.users, [])
  assert.equal(r2.page, 5)
  assert.equal(r2.pageSize, 100)
  assert.equal(ch.queryCalls.length - before, 2, '空页应多查一次兜底 count')
  const lastCall = ch.queryCalls[ch.queryCalls.length - 1]
  assert.ok(lastCall.sql.trim().startsWith('SELECT count() AS cnt FROM ('))
  assert.ok(callIdx >= 3)
})

test('C4. audience listApps 与 PortraitMetadataService 物理列过滤及 CH 失败降级', async () => {
  let failColumns = false
  const ch = {
    async query(sql) {
      if (sql.includes('FROM probe_x.users')) {
        return [{ app_id: 'app1', web_sites: ['web-a', 'web-b'] }, { app_id: 'app2', web_sites: null }]
      }
      if (sql.includes('system.columns')) {
        if (failColumns) throw new Error('system.columns unavailable')
        return [{ name: 'channel' }]
      }
      return []
    },
  }
  const metaRepo = createFakeRepo([
    { propertyName: 'channel', propertyType: 'string', status: MetaPropertyStatus.VALID },
    { propertyName: 'ghost_col', propertyType: 'string', status: MetaPropertyStatus.VALID },
    { propertyName: 'disabled_prop', propertyType: 'string', status: 0 },
  ])
  const metaService = new PortraitMetadataService(ch, { getUserPropertyList: async () => defaultUserMeta }, metaRepo)
  const evMeta1 = await metaService.getEventMetaList()
  assert.deepEqual(evMeta1, [{ propertyName: 'channel', propertyType: 'string' }])

  failColumns = true
  const freshMetaService = new PortraitMetadataService(ch, { getUserPropertyList: async () => defaultUserMeta }, metaRepo)
  const evMetaFallback = await freshMetaService.getEventMetaList()
  assert.deepEqual(evMetaFallback.map(e => e.propertyName), ['channel', 'ghost_col'], 'CH system.columns 失败应降级返回 MySQL 有效属性')

  const aud = new UserPortraitAudienceService(ch, metaService, createFakeRepo(), createFakeAuth())
  const apps = await aud.listApps()
  assert.deepEqual(apps, [{ appId: 'app1', webSites: ['web-a', 'web-b'] }, { appId: 'app2', webSites: [] }])
})

test('C5. audience queryUsers 内层 latestSub 聚合别名 latest_updated_at 不与 argMax 冲突（真实 CH 25.9 回归）', async () => {
  const { service, ch } = makeAudienceEnv({
    queryHandler: async sql => {
      if (sql.includes('total_count')) {
        return [
          { user_id: 'u100', app_id: 'app1', web_site: 'web1', updated_at: '2026-12-19 12:30:00', profile_json: '{"city":"上海","score":0}', total_count: '7' },
        ]
      }
      return []
    },
  })
  const res = await service.queryUsers({
    appId: 'app1',
    profileAsOf: '2026-12-20',
    source: { type: 'RULE', rule: makeRule('BJ') },
    sampleRate: 0.5,
    page: 1,
    pageSize: 20,
  }, userA)

  const pageCalls = ch.queryCalls.filter(c => c.sql.includes('total_count'))
  assert.equal(pageCalls.length, 1)
  const sql = pageCalls[0].sql
  assert.ok(sql.includes('argMax(profile_json, (updated_at, event_id)) AS profile_json, max(updated_at) AS latest_updated_at'), '内层 users 子查询必须紧邻 argMax 后输出 max(updated_at) AS latest_updated_at')
  const maxIdx = sql.lastIndexOf('max(updated_at)')
  assert.ok(maxIdx > 0, '分页 SQL 包含 latest_updated_at 聚合列')
  const latestEnd = sql.indexOf('GROUP BY app_id, user_id', maxIdx)
  assert.ok(latestEnd > maxIdx)
  const latestSubSql = sql.slice(maxIdx - 120, latestEnd)
  assert.ok(latestSubSql.includes('max(updated_at) AS latest_updated_at'), '内层子查询必须输出 max(updated_at) AS latest_updated_at')
  assert.ok(!latestSubSql.includes('max(updated_at) AS updated_at'), '内层子查询不得包含 max(updated_at) AS updated_at')
  assert.ok(!/argMax\([^)]*\(\s*max\(/.test(latestSubSql), 'argMax 元组参数不得嵌套 max 聚合')
  assert.ok(sql.includes("formatDateTime(lu.latest_updated_at, '%Y-%m-%dT%H:%i:%s', 'Asia/Shanghai')"), '外层 SELECT 应以东八区 ISO 格式输出 updated_at')
  const luJoinIdx = sql.lastIndexOf('LEFT JOIN (')
  const fromUsersIdx = sql.indexOf('FROM `probe_x`.`users`', luJoinIdx)
  const latestGroupIdx = sql.indexOf('GROUP BY app_id, user_id', fromUsersIdx)
  const latestWhereSql = sql.slice(fromUsersIdx, latestGroupIdx)
  assert.ok(!latestWhereSql.includes('app_id ='), 'queryUsers latestSub 右侧快照子查询不得按 appId 过滤（JOIN 已含 app_id）')
  assert.ok(latestWhereSql.includes('updated_at < toDateTime64('), 'latestSub 保留 profileAsOf 快照截止条件')

  assert.equal(res.total, 7)
  assert.equal(res.pageSize, 20)
  assert.deepEqual(res.users, [{
    userId: 'u100',
    appId: 'app1',
    webSite: 'web1',
    updatedAt: '2026-12-19 12:30:00',
    properties: { city: '上海', score: 0 },
  }])
  assertAllSqlParamsBound(sql, pageCalls[0].params)
})

// ---------- D. UserPortraitService.query 编排与容错 ----------

function makePortraitEnv(opts = {}) {
  const userMeta = opts.userMeta || defaultUserMeta
  const segmentRepo = createFakeRepo(opts.segments || [])
  const metaPropertyRepo = createFakeRepo(defaultEventMeta.map(e => ({ ...e, status: MetaPropertyStatus.VALID })))
  const userPropertyService = { getUserPropertyList: async () => clone(userMeta) }
  const ch = {
    calls: [],
    distCalls: [],
    zeroTarget: Boolean(opts.zeroTarget),
    async query(sql, params, settings) {
      params = params || {}
      ch.calls.push({ sql, params: clone(params), settings })
      assertAllSqlParamsBound(sql, params)
      if (sql.includes('system.columns')) return [{ name: 'channel' }]
      if (sql.includes('quantiles')) return [{ q0: ['10', '20', '30', '40'], q1: ['10', '20', '30', '40'] }]
      if (sql.trim().startsWith('SELECT count() AS cnt FROM (')) {
        const vals = Object.values(params)
        const isTarget = vals.includes('BJ_target')
        const isComp = vals.includes('SH_comp')
        const sampled = sql.includes('cityHash64')
        let n
        if (isTarget) {
          n = ch.zeroTarget ? 0 : (sampled ? 20 : 100)
        } else if (isComp) {
          n = sampled ? 10 : 50
        } else {
          n = sampled ? 40 : 200
        }
        return [{ cnt: String(n) }]
      }
      if (sql.includes(' AS axis, bucket_key')) {
        return [
          { axis: 'row', bucket_key: 's_A', bucket_label: 'A', cnt: '30' },
          { axis: 'row', bucket_key: 's_B', bucket_label: 'B', cnt: '70' },
          { axis: 'column', bucket_key: 'c_X', bucket_label: 'X', cnt: '30' },
          { axis: 'column', bucket_key: 'c_Y', bucket_label: 'Y', cnt: '70' },
        ]
      }
      if (sql.includes('bucket_key') || sql.includes('row_key')) {
        ch.distCalls.push({ sql, params: clone(params) })
        const vals = Object.values(params)
        if (vals.includes('fail_prop')) throw new Error('dimension boom')
        const crowdIds = Object.entries(params)
          .filter(([k, v]) => k.startsWith('crowd_id') && ['target', 'comparison_0', '__baseline__'].includes(v))
          .map(([, v]) => v)

        if (sql.includes('row_key')) {
          const out = []
          for (const cid of crowdIds) {
            out.push({ crowd_id: cid, row_key: 's_A', row_label: 'A', col_key: 'c_X', col_label: 'X', cnt: '10' })
          }
          return out
        }

        if (vals.includes('age')) {
          const out = []
          for (const cid of crowdIds) {
            out.push({ crowd_id: cid, bucket_key: 'r_0', bucket_label: '低值', cnt: '60' })
            out.push({ crowd_id: cid, bucket_key: 'r_1', bucket_label: '高值', cnt: '40' })
          }
          return out
        }

        const table = {
          target: { s_A: 30, s_B: 70 },
          comparison_0: { s_A: 10, s_B: 40 },
          __baseline__: { s_A: 50, s_B: 150 },
        }
        const out = []
        for (const cid of crowdIds) {
          const counts = table[cid]
          if (!counts) continue
          out.push({ crowd_id: cid, bucket_key: 's_A', bucket_label: 'A', cnt: String(counts.s_A) })
          out.push({ crowd_id: cid, bucket_key: 's_B', bucket_label: 'B', cnt: String(counts.s_B) })
        }
        return out
      }
      return []
    },
  }
  const metadataService = new PortraitMetadataService(ch, userPropertyService, metaPropertyRepo)
  const audienceService = new UserPortraitAudienceService(ch, metadataService, segmentRepo, createFakeAuth([99]))
  const portraitService = new UserPortraitService(ch, audienceService)
  return { ch, portraitService, audienceService, metadataService, segmentRepo }
}

const cityDim = { id: 'd_city', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string' }

test('D1. portrait query 正常 TGI：目标/对比人群汇总、基准分离、ratio 与 TGI 手算精确', async () => {
  const env = makePortraitEnv()
  const res = await env.portraitService.query({
    appId: 'app1',
    target: { type: 'RULE', rule: makeRule('BJ_target') },
    comparisons: [{ type: 'RULE', rule: makeRule('SH_comp') }],
    dimensions: [cityDim],
    sampleRate: 1,
    enableTgi: true,
  }, userA)

  assert.equal(res.crowdSummaries.length, 2, 'crowdSummaries 不含 TGI 基准')
  assert.deepEqual(res.crowdSummaries.map(c => c.crowdId), ['target', 'comparison_0'])
  assert.deepEqual(res.crowdSummaries.map(c => c.role), ['TARGET', 'COMPARISON'])
  assert.equal(res.crowdSummaries[0].totalUsers, 100)
  assert.equal(res.crowdSummaries[1].totalUsers, 50)
  assert.equal(res.tgiEnabled, true)
  assert.equal(res.sampleRate, 1)

  const dim0 = res.results[0]
  assert.equal(dim0.dimensionId, 'd_city')
  assert.equal(dim0.kind, 'PROPERTY')
  assert.equal(dim0.error, undefined)
  const targetSeries = dim0.series.find(s => s.crowdId === 'target')
  const compSeries = dim0.series.find(s => s.crowdId === 'comparison_0')
  assert.equal(targetSeries.values.s_A.count, 30)
  assert.equal(Number(targetSeries.values.s_A.ratio.toFixed(4)), 0.3)
  assert.equal(targetSeries.values.s_A.tgi, 120)
  assert.equal(compSeries.values.s_A.count, 10)
  assert.equal(Number(compSeries.values.s_A.ratio.toFixed(4)), 0.2)
  assert.equal(compSeries.values.s_A.tgi, 80)
  assert.equal(dim0.baselineSummary.values.s_A.count, 50)
  assert.equal(Number(dim0.baselineSummary.values.s_A.ratio.toFixed(4)), 0.25)

  const mainChCalls = env.ch.calls.filter(c => !c.sql.includes('system.columns'))
  assert.ok(mainChCalls.length > 0)
  for (const c of mainChCalls) {
    assert.ok(c.settings && c.settings.max_execution_time === 60, '画像 CH 查询必须带 max_execution_time=60')
  }
})

test('D2. portrait query 部分维度失败隔离：失败维度带 error，其它维度正常', async () => {
  const env = makePortraitEnv()
  const res = await env.portraitService.query({
    target: { type: 'RULE', rule: makeRule('BJ_target') },
    dimensions: [
      cityDim,
      { id: 'd_fail', kind: 'PROPERTY', propertyName: 'fail_prop', propertyType: 'string' },
    ],
    enableTgi: false,
  }, userA)
  assert.equal(res.results.length, 2)
  assert.equal(res.results[0].error, undefined)
  assert.equal(res.results[0].series[0].values.s_A.count, 30)
  assert.equal(res.results[1].dimensionId, 'd_fail')
  assert.ok(res.results[1].error && res.results[1].error.includes('dimension boom'))
  assert.deepEqual(res.results[1].buckets, [])
  assert.deepEqual(res.results[1].series, [])
})

test('D3. portrait query 目标人群为 0 时直接返回空桶且不发维度分布 SQL', async () => {
  const env = makePortraitEnv({ zeroTarget: true })
  const res = await env.portraitService.query({
    target: { type: 'RULE', rule: makeRule('BJ_target') },
    dimensions: [cityDim, { id: 'd_age', kind: 'PROPERTY', propertyName: 'age', propertyType: 'number' }],
    enableTgi: true,
  }, userA)
  assert.equal(res.crowdSummaries[0].sampledUsers, 0)
  assert.equal(res.results.length, 2)
  for (const r of res.results) {
    assert.deepEqual(r.buckets, [])
    assert.equal(r.series.length, 1)
    assert.equal(r.series[0].denominator, 0)
    assert.deepEqual(r.series[0].values, {})
  }
  assert.equal(env.ch.distCalls.length, 0, '目标人数为 0 不应白扫维度分布 SQL')
  assert.ok(!env.ch.calls.some(c => c.sql.includes('quantiles')), '目标人数为 0 不应发分位数预查询')
})

test('D4. portrait query sampleRate=0.2 抽样阈值参数 2000 传入维度 SQL', async () => {
  const env = makePortraitEnv()
  const res = await env.portraitService.query({
    target: { type: 'RULE', rule: makeRule('BJ_target') },
    dimensions: [cityDim],
    sampleRate: 0.2,
    enableTgi: false,
  }, userA)
  assert.equal(res.sampleRate, 0.2)
  assert.equal(res.crowdSummaries[0].totalUsers, 100)
  assert.equal(res.crowdSummaries[0].sampledUsers, 20)
  assert.ok(env.ch.distCalls.length > 0)
  for (const c of env.ch.distCalls) {
    assert.ok(c.sql.includes('cityHash64'), '维度 SQL 中的人群子查询应包含抽样条件')
    assert.ok(Object.values(c.params).includes(2000), '抽样阈值参数应为 2000（0.2*10000）')
  }
})

test('D5. portrait query 引用已删除/无权限/无快照分群整体抛 BusinessException', async () => {
  const env = makePortraitEnv({
    segments: [
      { segmentId: 'seg-deleted', name: '已删', isDeleted: true, scope: 'PUBLIC', snapshotId: 's1', status: 'READY' },
      { segmentId: 'seg-other-priv', name: '他人私有', isDeleted: false, creatorId: 2, scope: 'PERSONAL', snapshotId: 's2', status: 'READY' },
      { segmentId: 'seg-null-snap', name: '无快照', isDeleted: false, scope: 'PUBLIC', creatorId: 9, snapshotId: null, status: 'CALCULATING' },
    ],
  })
  for (const [segmentId, pattern] of [
    ['seg-deleted', /分群不存在/],
    ['seg-other-priv', /无权限/],
    ['seg-null-snap', /快照/],
  ]) {
    await assertBizReject(env.portraitService.query({
      target: { type: 'SEGMENT', segmentId },
      dimensions: [cityDim],
    }, userA), pattern)
    await assertBizReject(env.portraitService.query({
      target: { type: 'RULE', rule: makeRule('BJ_target') },
      comparisons: [{ type: 'SEGMENT', segmentId }],
      dimensions: [cityDim],
    }, userA), pattern)
  }
  assert.equal(env.ch.distCalls.length, 0)
})

test('D6. portrait query 数值默认分桶预查询与共享 session 的 SEGMENT 成员子查询', async () => {
  const env = makePortraitEnv({
    segments: [{
      segmentId: 'seg-pub',
      name: '公开分群',
      isDeleted: false,
      scope: 'PUBLIC',
      creatorId: 9,
      status: 'READY',
      snapshotId: 'snap-pub-1',
    }],
  })
  const res = await env.portraitService.query({
    target: { type: 'RULE', rule: makeRule('BJ_target') },
    comparisons: [{ type: 'SEGMENT', segmentId: 'seg-pub' }],
    dimensions: [{ id: 'd_age', kind: 'PROPERTY', propertyName: 'age', propertyType: 'number' }],
    sampleRate: 1,
    enableTgi: false,
  }, userA)
  assert.equal(res.results[0].error, undefined)
  assert.equal(res.results[0].series[0].values.r_0.count, 60)
  assert.equal(Number(res.results[0].series[0].values.r_0.ratio.toFixed(4)), 0.6)
  assert.ok(env.ch.calls.some(c => c.sql.includes('quantiles')), '数值 DEFAULT 属性应执行 quantiles 预查询')
  assert.ok(env.ch.distCalls[0].sql.includes('user_portrait_segment_members'))
  assert.ok(Object.values(env.ch.distCalls[0].params).includes('seg-pub'))
  assert.ok(Object.values(env.ch.distCalls[0].params).includes('snap-pub-1'))
})

test('D7. portrait query CUSTOM 数值维度返回精确 range 区间边界且 label 不变', async () => {
  const env = makePortraitEnv()
  const res = await env.portraitService.query({
    appId: 'app1',
    target: { type: 'RULE', rule: makeRule('BJ_target') },
    dimensions: [{
      id: 'd_age_custom', kind: 'PROPERTY', propertyName: 'age', propertyType: 'number',
      numericMode: 'CUSTOM',
      numericBuckets: [{ min: 0, max: 18, label: '未成年' }, { min: 18, max: 60 }],
      display: { chartType: 'COLUMN', viewMode: 'INDEPENDENT', sortRule: 'DEFAULT', topN: 20, showTgi: false },
    }],
    sampleRate: 1,
    enableTgi: false,
  }, userA)

  assert.equal(res.results[0].error, undefined)
  const buckets = res.results[0].buckets
  const r0 = buckets.find(b => b.key === 'r_0')
  const r1 = buckets.find(b => b.key === 'r_1')
  assert.ok(r0 && r1, `应返回 r_0 与 r_1 桶: ${JSON.stringify(buckets)}`)
  assert.deepEqual(r0.range, { min: 0, max: 18 })
  assert.deepEqual(r1.range, { min: 18, max: 60 })
  assert.equal(r0.label, '低值')
  assert.equal(r1.label, '高值')
  assert.equal(r0.kind, 'RANGE')
  assert.equal(r0.sortOrder, 0)
  assert.ok(!env.ch.calls.some(c => c.sql.includes('quantiles')), 'CUSTOM 数值维度不应触发分位数预查询')
})

test('D8. portrait query 可选第三参 chSettings 透传到全部画像 CH 查询，默认仍 60s', async () => {
  const env = makePortraitEnv()
  const customSettings = { output_format_json_quote_64bit_integers: 1, max_execution_time: 180 }
  await env.portraitService.query({
    appId: 'app1',
    target: { type: 'RULE', rule: makeRule('BJ_target') },
    dimensions: [cityDim, { id: 'd_age', kind: 'PROPERTY', propertyName: 'age', propertyType: 'number' }],
    enableTgi: true,
  }, userA, customSettings)
  const mainChCalls = env.ch.calls.filter(c => !c.sql.includes('system.columns'))
  assert.ok(mainChCalls.length > 0)
  for (const c of mainChCalls) {
    assert.equal(c.settings?.max_execution_time, 180, `query 传入的 chSettings 应透传到查询: ${c.sql.slice(0, 80)}`)
  }

  const defaultEnv = makePortraitEnv()
  await defaultEnv.portraitService.query({
    appId: 'app1',
    target: { type: 'RULE', rule: makeRule('BJ_target') },
    dimensions: [cityDim],
    enableTgi: false,
  }, userA)
  for (const c of defaultEnv.ch.calls.filter(c => !c.sql.includes('system.columns'))) {
    assert.equal(c.settings?.max_execution_time, 60)
  }
})

function extractLuSubquery(sql) {
  const m = String(sql).match(/LEFT JOIN \((SELECT app_id, user_id, argMax\(profile_json[\s\S]*?)\) AS lu ON/)
  assert.ok(m, `应存在 LEFT JOIN (...) AS lu 属性快照子查询: ${sql.slice(0, 200)}`)
  return m[1]
}

test('D9. portrait query 规范化 req.appId（trim）并拒绝非字符串/纯空白 appId', async () => {
  const seenMetaAppIds = []
  const env = makePortraitEnv()
  const origGetUserMetaList = env.metadataService.getUserMetaList.bind(env.metadataService)
  env.metadataService.getUserMetaList = async appId => {
    seenMetaAppIds.push(appId)
    return origGetUserMetaList(appId)
  }
  const res = await env.portraitService.query({
    appId: '  app-a  ',
    target: { type: 'RULE', rule: { conditionGroups: [{ logic: 'AND', conditions: [{ type: 'PROPERTY', filter: { propertyName: 'city', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'BJ_target' } }] }] } },
    dimensions: [cityDim],
  }, userA)
  assert.equal(res.appId, 'app-a')
  assert.deepEqual(seenMetaAppIds, ['app-a'])

  const badEnv = makePortraitEnv()
  for (const badAppId of [123, '   ', '', null]) {
    await assertBizReject(badEnv.portraitService.query({
      appId: badAppId,
      target: { type: 'RULE', rule: makeRule('BJ_target') },
      dimensions: [cityDim],
    }, userA), /appId/)
  }
  assert.equal(badEnv.ch.distCalls.length, 0, '非法 appId 不得发维度查询')
  assert.ok(!badEnv.ch.calls.some(c => !c.sql.includes('system.columns')), '非法 appId 不得发业务 CH 查询')
})

test('D10. 全局 appId 只用于选人基础集，维度属性快照 lu 关联子查询不按全局 appId 过滤', async () => {
  const env = makePortraitEnv({
    segments: [{ segmentId: 'seg-other-app', name: '他端分群', scope: 'PUBLIC', creatorId: 9, isDeleted: false, status: 'READY', snapshotId: 'snap-other-1' }],
  })
  const crossDim = {
    id: 'd_cross_a3',
    kind: 'CROSS',
    rowProperty: { propertyName: 'age', numericMode: 'DEFAULT' },
    columnProperty: { propertyName: 'city', numericMode: 'DISCRETE' },
  }
  await env.portraitService.query({
    appId: 'app-global',
    profileAsOf: '2026-12-15',
    target: { type: 'SEGMENT', segmentId: 'seg-other-app' },
    dimensions: [
      { id: 'd_city_p', kind: 'PROPERTY', propertyName: 'city', propertyType: 'string' },
      { id: 'd_age_q', kind: 'PROPERTY', propertyName: 'age', propertyType: 'number' },
      crossDim,
      { id: 'd_bm_q', kind: 'BEHAVIOR', behaviorMode: 'BEHAVIOR_METRIC', eventName: 'purchase', metric: 'COUNT', numericMode: 'DEFAULT', timeRange: ['2026-12-01', '2026-12-15'] },
    ],
    enableTgi: false,
  }, userA)
  const quantileCalls = env.ch.calls.filter(c => c.sql.includes('quantiles') && c.sql.includes('AS lu ON'))
  assert.ok(quantileCalls.length >= 2, 'PROPERTY 数值与 CROSS 数值分位数预查询应关联 lu')
  for (const c of quantileCalls) {
    const lu = extractLuSubquery(c.sql)
    assert.ok(!lu.includes('app_id ='), `quantile lu 子查询不得过滤 app_id: ${lu}`)
    assert.ok(lu.includes('updated_at < toDateTime64('), 'quantile lu 子查询仍保留 profileAsOf 截止条件')
  }

  const topCalls = env.ch.calls.filter(c => c.sql.includes("'row' AS axis"))
  assert.ok(topCalls.length >= 1)
  assert.ok(!extractLuSubquery(topCalls[0].sql).includes('app_id ='), 'cross top lu 子查询不得过滤 app_id')

  const distLuCalls = env.ch.distCalls.filter(c => c.sql.includes(' AS lu ON'))
  assert.ok(distLuCalls.length >= 1, '应生成带 lu 的属性/交叉分布 SQL')
  for (const c of distLuCalls) {
    const luDist = extractLuSubquery(c.sql)
    assert.ok(!luDist.includes('app_id ='), `属性/交叉分布 lu 子查询不得过滤 app_id: ${luDist}`)
    assert.ok(luDist.includes('updated_at < toDateTime64('))
  }

  // base_users / 规则选人的 appId 过滤保留：传 appId 给 ALL 子查询或规则时仍按 app_id 选基础用户
  const baseAud = makeAudienceEnv()
  const s = { params: {}, seq: 0 }
  const baseResolved = baseAud.service.resolveSourceUserSet({ type: 'ALL' }, { appId: 'app-A', sampleRate: 1 }, s, { userMetaMap: new Map(), eventMetaMap: new Map(), segmentMap: new Map(), isAdmin: false, user: userA })
  assert.ok(baseResolved.unsampledUserSetSql.includes('app_id ='), 'base_users 基础用户集保留 appId 过滤')
})

test('D11. M-9d：分位数预查询 toNumArray 过滤 null/undefined/空串，不把 null 当 0 生成 0 边界区间', async () => {
  const env = makePortraitEnv()
  const origQuery = env.ch.query.bind(env.ch)
  env.ch.query = async (sql, params, settings) => {
    if (sql.includes('quantiles')) {
      return [{ q0: [null, '10', '', 20] }]
    }
    return origQuery(sql, params, settings)
  }
  const res = await env.portraitService.query({
    target: { type: 'RULE', rule: makeRule('BJ_target') },
    dimensions: [{ id: 'd_age', kind: 'PROPERTY', propertyName: 'age', propertyType: 'number' }],
    enableTgi: false,
  }, userA)
  assert.equal(res.results[0].error, undefined)
  const ranges = res.results[0].buckets.filter(b => b.kind === 'RANGE').map(b => b.range)
  assert.equal(ranges.length, 3, `10 与 20 两个有效分位点应产生 3 个区间，实际: ${JSON.stringify(ranges)}`)
  assert.deepEqual(ranges[0], { min: null, max: 10 })
  assert.deepEqual(ranges[1], { min: 10, max: 20 })
  assert.deepEqual(ranges[2], { min: 20, max: null })

  const allNullEnv = makePortraitEnv()
  const origAllNullQuery = allNullEnv.ch.query.bind(allNullEnv.ch)
  allNullEnv.ch.query = async (sql, params, settings) => {
    if (sql.includes('quantiles')) return [{ q0: [null, null] }]
    return origAllNullQuery(sql, params, settings)
  }
  const allNullRes = await allNullEnv.portraitService.query({
    target: { type: 'RULE', rule: makeRule('BJ_target') },
    dimensions: [{ id: 'd_age', kind: 'PROPERTY', propertyName: 'age', propertyType: 'number' }],
    enableTgi: false,
  }, userA)
  const allNullRanges = allNullRes.results[0].buckets.filter(b => b.kind === 'RANGE').map(b => b.range)
  assert.ok(!allNullRanges.some(r => r && (r.min === 0 || r.max === 0)), `null 分位数不得产生 0 边界区间: ${JSON.stringify(allNullRanges)}`)
})

// ---------- E. Template & Report 服务 ----------

function makeTemplateEnv() {
  const templateRepo = createFakeRepo()
  const auth = createFakeAuth([99])
  const service = new UserPortraitTemplateService(templateRepo, auth)
  return { templateRepo, auth, service }
}

function makeReportEnv() {
  const reportRepo = createFakeRepo()
  const auth = createFakeAuth([99])
  const portraitMock = {
    calls: [],
    async query(req, user) {
      portraitMock.calls.push({ req: clone(req), user: clone(user) })
      return { ...clone(makeWorkbookFixture(true)), queryId: 'recalc-new-result', updateTime: '2026-12-22T09:00:00.000Z' }
    },
  }
  const service = new UserPortraitReportService(reportRepo, auth, portraitMock)
  return { reportRepo, auth, portraitMock, service }
}

test('E1. Template CRUD 全链路权限、软删除与 config 校验', async () => {
  const { templateRepo, service } = makeTemplateEnv()
  const config = { dimensions: [cityDim], sampleRate: 0.5, enableTgi: true }
  const created = await service.create({ name: '我的画像模版', config }, userA)
  assert.equal(created.scope, 'PERSONAL')
  assert.deepEqual(created.config, config)
  assert.equal(new Date(created.createTime).toISOString(), created.createTime)

  await assertBizReject(service.detail({ templateId: created.templateId }, userB), /无权限/)
  assert.equal((await service.list({}, userB)).total, 0)

  await service.update({ templateId: created.templateId, scope: 'PUBLIC' }, userA)
  const bDetail = await service.detail({ templateId: created.templateId }, userB)
  assert.equal(bDetail.scope, 'PUBLIC')
  assert.equal(bDetail.name, '我的画像模版')
  await assertBizReject(service.update({ templateId: created.templateId, name: 'B篡改' }, userB), /无权限/)
  await assertBizReject(service.delete({ templateId: created.templateId }, userB), /无权限/)
  assert.equal(templateRepo._rows[0].isDeleted, false)

  const adminUpd = await service.update({ templateId: created.templateId, name: 'Admin修改' }, adminUser)
  assert.equal(adminUpd.name, 'Admin修改')
  assert.deepEqual(await service.delete({ templateId: created.templateId }, adminUser), { success: true })
  assert.equal((await service.list({}, userB)).total, 0)
  await assertBizReject(service.detail({ templateId: created.templateId }, userA), /不存在/)

  const badConfigs = [
    null,
    [],
    { dimensions: 'not-array' },
    { dimensions: [], sampleRate: 0 },
    { dimensions: [], sampleRate: 1.2 },
    { dimensions: [], enableTgi: 'true' },
    { dimensions: [{ id: '', kind: 'PROPERTY' }] },
    { dimensions: [{ id: 'x', kind: 'PIE' }] },
    { dimensions: Array.from({ length: 20 }, (_, i) => ({ id: `d${i}`, kind: 'PROPERTY' })) },
  ]
  for (const bad of badConfigs) {
    await assertBizReject(service.create({ name: '坏配置', config: bad }, userA))
  }
  assert.equal(templateRepo._rows.filter(r => !r.isDeleted).length, 0)

  const draft = await service.create({ name: '空维度草稿模版', config: { dimensions: [] } }, userA)
  assert.deepEqual(draft.config.dimensions, [])
})

test('E2. Report save/detail 持久化快照不受入参后续修改影响且不触发查询', async () => {
  const { portraitMock, service } = makeReportEnv()
  const reqCopy = {
    target: { type: 'RULE', rule: makeRule('BJ_target') },
    dimensions: [cityDim],
    sampleRate: 1,
  }
  const resCopy = makeWorkbookFixture(true)
  const saved = await service.save({ name: '报告A', request: reqCopy, result: resCopy, crowdSnapshot: { foo: 1 } }, userA)
  assert.equal(typeof saved.reportId, 'string')
  assert.ok(saved.dataAsOf && !Number.isNaN(Date.parse(saved.dataAsOf)))

  reqCopy.sampleRate = 0.33
  reqCopy.target.rule.conditionGroups[0].conditions[0].filter.propertyValue = 'HACKED'
  resCopy.queryId = 'MUTATED'
  resCopy.results[0].title = 'MUTATED_TITLE'

  const detail = await service.detail({ reportId: saved.reportId }, userA)
  assert.equal(detail.request.sampleRate, 1)
  assert.equal(detail.request.target.rule.conditionGroups[0].conditions[0].filter.propertyValue, 'BJ_target')
  assert.equal(detail.result.queryId, 'q-fixture-1')
  assert.equal(detail.result.results[0].title, '城市')
  assert.deepEqual(detail.crowdSnapshot, { foo: 1 })
  assert.equal(portraitMock.calls.length, 0, 'detail 不得调用画像查询')
})

test('E3. Report recalculate 只读重算不覆盖快照，update 后才更新结果', async () => {
  const { portraitMock, service } = makeReportEnv()
  const saved = await service.save({
    name: '可重算报告',
    request: { target: { type: 'RULE', rule: makeRule('BJ_target') }, dimensions: [cityDim] },
    result: makeWorkbookFixture(true),
  }, userA)

  await assertBizReject(service.recalculate({ reportId: saved.reportId }, userB), /无权限/)
  assert.equal(portraitMock.calls.length, 0, '无权限重算不应执行查询')

  const recalced = await service.recalculate({ reportId: saved.reportId }, userA)
  assert.equal(recalced.queryId, 'recalc-new-result')
  assert.equal(portraitMock.calls.length, 1)
  assert.deepEqual(portraitMock.calls[0].req, saved.request)
  assert.deepEqual(portraitMock.calls[0].user, userA)

  const afterRecalc = await service.detail({ reportId: saved.reportId }, userA)
  assert.equal(afterRecalc.result.queryId, 'q-fixture-1', 'recalculate 绝不写回报告快照')

  const nextResult = makeWorkbookFixture(false)
  nextResult.queryId = 'updated-snapshot-result'
  await service.update({ reportId: saved.reportId, result: nextResult, name: '改名后报告' }, userA)
  const afterUpdate = await service.detail({ reportId: saved.reportId }, userA)
  assert.equal(afterUpdate.result.queryId, 'updated-snapshot-result')
  assert.equal(afterUpdate.name, '改名后报告')
})

test('E4. Report 公开/个人权限矩阵与 recalculate/update/delete 权限', async () => {
  const { service } = makeReportEnv()
  const pubReport = await service.save({
    name: 'A公开报告',
    scope: 'PUBLIC',
    request: { target: { type: 'RULE', rule: makeRule() }, dimensions: [cityDim] },
    result: makeWorkbookFixture(true),
  }, userA)
  const privReport = await service.save({
    name: 'A个人报告',
    request: { target: { type: 'RULE', rule: makeRule() }, dimensions: [cityDim] },
    result: makeWorkbookFixture(true),
  }, userA)

  await assertBizReject(service.detail({ reportId: privReport.reportId }, userB), /无权限/)
  const bView = await service.detail({ reportId: pubReport.reportId }, userB)
  assert.equal(bView.name, 'A公开报告')
  await assertBizReject(service.update({ reportId: pubReport.reportId, name: 'B改' }, userB), /无权限/)
  await assertBizReject(service.delete({ reportId: pubReport.reportId }, userB), /无权限/)

  await service.update({ reportId: pubReport.reportId, name: 'Admin改' }, adminUser)
  assert.deepEqual(await service.delete({ reportId: pubReport.reportId }, adminUser), { success: true })
  assert.equal((await service.list({}, userB)).list.some(i => i.reportId === pubReport.reportId), false)
})

test('E5. Report 超 10MB 拒绝、JSON 结构校验与 list 分页/keyword', async () => {
  const { service } = makeReportEnv()
  assert.equal(MAX_REPORT_JSON_SIZE, 10 * 1024 * 1024)
  const bigResult = makeWorkbookFixture(true)
  bigResult.bigPadding = 'x'.repeat(MAX_REPORT_JSON_SIZE + 10)
  await assertBizReject(
    service.save({ name: '超大报告', request: { target: { type: 'RULE', rule: makeRule() } }, result: bigResult }, userA),
    /数据过大/,
  )
  await assertBizReject(service.save({ name: '坏结果', request: {}, result: { foo: 1 } }, userA), /报告/)
  await assertBizReject(service.save({ name: '坏请求', request: [], result: makeWorkbookFixture() }, userA), /request/)

  const names = ['留存报告A', '转化报告B-特定词', '付费报告C']
  for (const name of names) {
    await service.save({
      name,
      request: { target: { type: 'RULE', rule: makeRule() } },
      result: makeWorkbookFixture(true),
    }, userA)
  }
  await service.save({
    name: 'B的公开特定词报告',
    scope: 'PUBLIC',
    request: { target: { type: 'RULE', rule: makeRule() } },
    result: makeWorkbookFixture(true),
  }, userB)

  assert.equal((await service.list({}, userA)).total, 4)
  assert.equal((await service.list({ scope: 'PERSONAL' }, userB)).total, 0)
  const kw = await service.list({ keyword: '特定词' }, userA)
  assert.equal(kw.total, 2)
  const page1 = await service.list({ page: 1, pageSize: 2 }, userA)
  assert.equal(page1.list.length, 2)
  assert.equal(page1.total, 4)
  assert.equal(page1.pageSize, 2)
  assert.equal(page1.page, 1)
})

test('E6. template/update 与 report/update 返回库内最新实体（updateTime 实时、空 patch 也重读）', async () => {
  const tEnv = makeTemplateEnv()
  const tCreated = await tEnv.service.create({ name: '模版原名', config: { dimensions: [cityDim] } }, userA)
  let findOneAfterUpdate = 0
  const origTplUpdate = tEnv.templateRepo.update.bind(tEnv.templateRepo)
  let tplUpdatedFlag = false
  tEnv.templateRepo.update = async (...args) => {
    const r = await origTplUpdate(...args)
    tplUpdatedFlag = true
    return r
  }
  const origTplFindOne = tEnv.templateRepo.findOne.bind(tEnv.templateRepo)
  tEnv.templateRepo.findOne = async (...args) => {
    const r = await origTplFindOne(...args)
    if (tplUpdatedFlag) findOneAfterUpdate++
    return r
  }
  const tUpdated = await tEnv.service.update({ templateId: tCreated.templateId, name: '模版新名' }, userA)
  assert.equal(tUpdated.name, '模版新名')
  assert.ok(new Date(tUpdated.updateTime).getTime() > new Date(tCreated.updateTime).getTime(), 'template/update 返回的 updateTime 应为库内更新后的最新时间')
  assert.ok(findOneAfterUpdate >= 1, 'update 后应重新 findOne 读取库内实体')

  findOneAfterUpdate = 0
  await tEnv.service.update({ templateId: tCreated.templateId }, userA)
  assert.ok(findOneAfterUpdate >= 1, '空 patch 的 template/update 也重读库内实体')

  const rEnv = makeReportEnv()
  const rCreated = await rEnv.service.save({
    name: '报告原名',
    request: { target: { type: 'RULE', rule: makeRule('BJ_target') }, dimensions: [cityDim] },
    result: makeWorkbookFixture(true),
  }, userA)
  let rFindOneAfterUpdate = 0
  let rUpdatedFlag = false
  const origRepUpdate = rEnv.reportRepo.update.bind(rEnv.reportRepo)
  rEnv.reportRepo.update = async (...args) => {
    const r = await origRepUpdate(...args)
    rUpdatedFlag = true
    return r
  }
  const origRepFindOne = rEnv.reportRepo.findOne.bind(rEnv.reportRepo)
  rEnv.reportRepo.findOne = async (...args) => {
    const r = await origRepFindOne(...args)
    if (rUpdatedFlag) rFindOneAfterUpdate++
    return r
  }
  const rUpdated = await rEnv.service.update({ reportId: rCreated.reportId, name: '报告新名', description: '新描述' }, userA)
  assert.equal(rUpdated.name, '报告新名')
  assert.equal(rUpdated.description, '新描述')
  assert.ok(new Date(rUpdated.updateTime).getTime() > new Date(rCreated.updateTime).getTime(), 'report/update 返回的 updateTime 应为库内更新后的最新时间')
  assert.ok(rFindOneAfterUpdate >= 1, 'report/update 后应重新 findOne')

  rFindOneAfterUpdate = 0
  const rNoPatch = await rEnv.service.update({ reportId: rCreated.reportId }, userA)
  assert.ok(rFindOneAfterUpdate >= 1, '空 patch 的 report/update 也重读库内实体')
  assert.equal(rNoPatch.name, '报告新名')
})

// ---------- F. 下载与 Excel 导出 ----------

function makeExportEnv(opts = {}) {
  const redis = createFakeRedis()
  const queue = createFakeQueue()
  const recordService = createFakeRecordService()
  const auth = createFakeAuth([99])
  const { service: realReportService, reportRepo, portraitMock: reportPortraitMock } = makeReportEnv()
  const reportService = opts.reportService || realReportService
  const exportService = new UserPortraitExportService(redis, queue, recordService, reportService, auth)
  return { redis, queue, recordService, auth, reportService, reportRepo, reportPortraitMock, exportService }
}

test('F1. createDownload 互斥校验、RUNNING 写 Redis、入队参数与 reportId 权限预检', async () => {
  const env = makeExportEnv()
  await assertBizReject(env.exportService.createDownload({ reportId: 'r1', request: { target: {} } }, userA), /必须且只能传一个/)
  await assertBizReject(env.exportService.createDownload({}, userA), /必须且只能传一个/)
  await assertBizReject(env.exportService.createDownload({ reportId: '   ' }, userA), /必须且只能传一个/)
  assert.equal(env.queue.jobs.length, 0)

  const reqPayload = { target: { type: 'RULE', rule: makeRule('BJ_target') }, dimensions: [cityDim] }
  const { taskId } = await env.exportService.createDownload({ request: reqPayload }, userA)
  assert.ok(typeof taskId === 'string' && taskId.length > 0)
  const stored = await env.redis.get(PORTRAIT_DOWNLOAD_TASK_KEY + taskId)
  assert.equal(stored.status, 'RUNNING')
  assert.equal(stored.initiator.userId, 1)
  assert.equal(stored.initiator.username, 'alice')
  assert.deepEqual(stored.request, reqPayload)
  assert.equal(stored.reportId, undefined)
  assert.equal(env.queue.jobs.length, 1)
  assert.equal(env.queue.jobs[0].name, PORTRAIT_DOWNLOAD_TASK)
  assert.equal(PORTRAIT_DOWNLOAD_TASK, 'user-portrait-download-task')
  assert.equal(env.queue.jobs[0].opts.jobId, taskId)
  assert.equal(env.recordService.taskCalls.length, 1)
  assert.equal(env.recordService.taskCalls[0][1], '用户群画像分析导出')

  // 报告不存在或无权查看时不入队
  const personalReport = await env.reportService.save({
    name: '私有报告',
    request: reqPayload,
    result: makeWorkbookFixture(true),
  }, userA)
  await assertBizReject(env.exportService.createDownload({ reportId: personalReport.reportId }, userB), /无权限/)
  await assertBizReject(env.exportService.createDownload({ reportId: 'does-not-exist' }, userA), /不存在/)
  assert.equal(env.queue.jobs.length, 1, '权限失败不得入队')

  const pubDownload = await env.exportService.createDownload({ reportId: personalReport.reportId }, userA)
  assert.equal(env.queue.jobs.length, 2)
  assert.equal(env.queue.jobs[1].data.reportId, personalReport.reportId)
  assert.equal(env.queue.jobs[1].data.request, undefined)
  assert.ok(pubDownload.taskId)
})

test('F1b. createDownload 严格类型二选一校验与 queue.add 失败补偿（Redis FAIL + 任务状态 3）', async () => {
  const reqPayload = { target: { type: 'RULE', rule: makeRule('BJ_target') }, dimensions: [cityDim] }
  for (const bad of [
    { reportId: 123, request: reqPayload },
    { reportId: 123 },
    { reportId: '   ', request: reqPayload },
    { reportId: '', request: reqPayload },
    { request: [] },
    { request: 'str' },
    { request: 123 },
    { request: [] , reportId: null },
  ]) {
    const env = makeExportEnv()
    await assertBizReject(env.exportService.createDownload(bad, userA))
    assert.equal(env.queue.jobs.length, 0, `非法入参不得入队: ${JSON.stringify(bad)}`)
  }

  const env = makeExportEnv()
  env.recordService.failRecordTask = true
  let capturedTaskId = ''
  env.queue.add = async (name, data) => {
    capturedTaskId = data.taskId
    throw new Error('bullmq enqueue timeout')
  }
  await assertBizReject(env.exportService.createDownload({ request: reqPayload }, userA), /提交导出任务失败|enqueue/)
  assert.ok(capturedTaskId)
  const failedTask = await env.redis.get(PORTRAIT_DOWNLOAD_TASK_KEY + capturedTaskId)
  assert.ok(failedTask, 'queue.add 失败后 Redis 应写入任务状态记录')
  assert.equal(failedTask.status, 'FAIL')
  assert.deepEqual(failedTask.request, reqPayload)
  assert.ok(env.recordService.statusCalls.some(c => c[0] === capturedTaskId && c[1] === 3 && /enqueue/.test(String(c[3]))), 'queue.add 失败应补偿 updateTaskStatus 为 3')
})

test('F2. queryDownloadTask 归属/admin 校验、状态与 downloadUrl 映射', async () => {
  const env = makeExportEnv()
  const { taskId } = await env.exportService.createDownload({ request: { target: { type: 'RULE', rule: makeRule() } } }, userA)

  await assertBizReject(env.exportService.queryDownloadTask('', userA), /taskId 不合法/)
  await assertBizReject(env.exportService.queryDownloadTask('a'.repeat(65), userA), /taskId 不合法/)
  await assertBizReject(env.exportService.queryDownloadTask(null, userA), /taskId 不合法/)
  await assertBizReject(env.exportService.queryDownloadTask('missing-task', userA), /不存在或已过期/)
  await assertBizReject(env.exportService.queryDownloadTask(taskId, userB), /无权/)

  const running = await env.exportService.queryDownloadTask(taskId, userA)
  assert.deepEqual(running, { status: 'RUNNING' })

  const stored = await env.redis.get(PORTRAIT_DOWNLOAD_TASK_KEY + taskId)
  await env.redis.set(PORTRAIT_DOWNLOAD_TASK_KEY + taskId, { ...stored, status: 'SUCCESS', downloadUrl: 'https://minio/dl.xlsx' }, 1800)
  const doneByOwner = await env.exportService.queryDownloadTask(taskId, userA)
  assert.deepEqual(doneByOwner, { status: 'SUCCESS', downloadUrl: 'https://minio/dl.xlsx' })
  const doneByAdmin = await env.exportService.queryDownloadTask(taskId, adminUser)
  assert.deepEqual(doneByAdmin, { status: 'SUCCESS', downloadUrl: 'https://minio/dl.xlsx' })
})

test('F3. buildPortraitWorkbook 真实 ExcelJS 生成 Buffer 并读回校验 sheet/格式/数值', async () => {
  const fixture = makeWorkbookFixture(true)
  fixture.results.push({
    dimensionId: 'd_beh_first',
    kind: 'BEHAVIOR',
    behaviorMode: 'EVENT_PROPERTY',
    valueMode: 'FIRST',
    title: '购买渠道首次',
    buckets: [{ key: 'b_A', label: '甲', kind: 'VALUE', sortOrder: 0 }],
    series: [
      { crowdId: 'target', name: '目标人群', role: 'TARGET', totalUsers: 100, sampledUsers: 100, triggeredUsers: 77, denominator: 77, values: { b_A: { count: 50, ratio: 50 / 77, crowdRatio: 0.5, tgi: null } } },
      { crowdId: 'comparison_0', name: '对比人群1', role: 'COMPARISON', totalUsers: 80, sampledUsers: 80, denominator: 80, values: { b_A: { count: 0, ratio: 0, tgi: null } } },
    ],
    ratioBaseLabel: '占该人群触发该事件的用户数',
    ratiosMayExceedTotal: false,
    bucketsTruncated: false,
  })
  const wb = buildPortraitWorkbook(fixture)
  assert.deepEqual(wb.worksheets.map(w => w.name), ['人群概览', '属性分布', '属性交叉分布', '用户行为分布', '显著特征Top10'])

  const buf = await wb.xlsx.writeBuffer()
  assert.ok(buf && buf.byteLength > 0, 'workbook.xlsx.writeBuffer 必须产出非空内容')

  const reloaded = new ExcelJS.Workbook()
  await reloaded.xlsx.load(Buffer.from(buf))

  function colByHeader(ws, text) {
    let col = 0
    ws.getRow(1).eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (cell.value === text) col = colNumber
    })
    assert.ok(col > 0, `${ws.name} 表头缺少 ${text}`)
    return col
  }

  const propSheet = reloaded.getWorksheet('属性分布')
  const headerVals = []
  propSheet.getRow(1).eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headerVals[colNumber - 1] = cell.value
  })
  assert.ok(headerVals.includes('目标人群·占比'), `属性分布表头应含 目标人群·占比，实际: ${JSON.stringify(headerVals)}`)
  assert.ok(headerVals.includes('目标人群·人数'))
  assert.ok(headerVals.includes('目标人群·TGI'))
  const countCol = colByHeader(propSheet, '目标人群·人数')
  const ratioCol = colByHeader(propSheet, '目标人群·占比')
  const tgiCol = colByHeader(propSheet, '目标人群·TGI')
  assert.equal(propSheet.getRow(2).getCell(countCol).value, 30)
  assert.equal(Math.abs(Number(propSheet.getRow(2).getCell(ratioCol).value) - 0.3) < 1e-9, true)
  assert.equal(propSheet.getRow(2).getCell(ratioCol).numFmt, '0.00%')
  assert.equal(propSheet.getRow(2).getCell(tgiCol).value, 120)
  assert.equal(propSheet.getRow(2).getCell(tgiCol).numFmt, '0.00')
  assert.equal(propSheet.getRow(1).font.bold, true, '表头行应加粗')

  const crossSheet = reloaded.getWorksheet('属性交叉分布')
  assert.equal(crossSheet.actualRowCount, 5, 'CROSS 2x2 应有 1 表头 + 4 组合行')
  assert.equal(crossSheet.getRow(2).getCell(2).value, 'R1')
  assert.equal(crossSheet.getRow(2).getCell(3).value, 'C1')
  const crossRatioCol = colByHeader(crossSheet, '目标人群·占比')
  assert.equal(Number(crossSheet.getRow(2).getCell(crossRatioCol).value), 0.1)
  assert.equal(crossSheet.getRow(2).getCell(crossRatioCol).numFmt, '0.00%')

  const behSheet = reloaded.getWorksheet('用户行为分布')
  assert.equal(behSheet.getRow(2).getCell(2).value, 'X')
  assert.equal(behSheet.getRow(2).getCell(3).value, '目标人群占比')
  const behRatioCol = colByHeader(behSheet, '目标人群·占比')
  const behTgiCol = colByHeader(behSheet, '目标人群·TGI')
  assert.equal(Number(behSheet.getRow(2).getCell(behRatioCol).value), 0.2)
  assert.equal(behSheet.getRow(2).getCell(behRatioCol).numFmt, '0.00%')
  assert.equal(behSheet.getRow(2).getCell(behTgiCol).value, null, 'TGI null 必须写为 Excel 空单元格')

  const behHeadersAll = []
  behSheet.getRow(1).eachCell({ includeEmpty: true }, (cell, colNumber) => {
    behHeadersAll[colNumber - 1] = cell.value
  })
  assert.equal(behHeadersAll[behHeadersAll.length - 2], '目标人群·触发人数', '行为 Sheet 倒数第二列应为 目标人群·触发人数')
  assert.equal(behHeadersAll[behHeadersAll.length - 1], '对比人群1·触发人数', '行为 Sheet 最后一列应为 对比人群1·触发人数')
  const targetTrigCol = colByHeader(behSheet, '目标人群·触发人数')
  const compTrigCol = colByHeader(behSheet, '对比人群1·触发人数')
  assert.ok(targetTrigCol > behTgiCol, '触发人数列组在所有人群人数/占比/TGI 列之后')
  let firstRow = null
  behSheet.eachRow(row => {
    if (row.getCell(1).value === '购买渠道首次') firstRow = row
  })
  assert.ok(firstRow, '应存在 购买渠道首次 数据行')
  assert.equal(firstRow.getCell(targetTrigCol).value, 77, 'FIRST 行触发人数写真实触发人数')
  assert.equal(firstRow.getCell(compTrigCol).value, null, 'series 无 triggeredUsers 时写空单元格')
  assert.equal(behSheet.getRow(2).getCell(targetTrigCol).value, null, 'REACH 非触发模式触发人数列为空')

  const overviewSheet = reloaded.getWorksheet('人群概览')
  let sampleRateCell = null
  overviewSheet.eachRow(row => {
    if (row.getCell(1).value === '抽样比例') sampleRateCell = row.getCell(2)
  })
  assert.ok(sampleRateCell)
  assert.equal(sampleRateCell.value, 1)
  assert.equal(sampleRateCell.numFmt, '0.00%')
  const overviewText = []
  overviewSheet.eachRow(row => {
    overviewText.push(row.getCell(2).value, row.getCell(4).value)
  })
  assert.ok(overviewText.includes('目标人群'))
  assert.ok(overviewText.includes('规则筛选'))
  assert.ok(overviewText.includes('已有分群'))

  const topSheet = reloaded.getWorksheet('显著特征Top10')
  assert.equal(topSheet.getRow(2).getCell(1).value, 1)
  assert.equal(topSheet.getRow(2).getCell(2).value, '城市')
  assert.equal(Number(topSheet.getRow(2).getCell(4).value), 0.3)
  assert.equal(topSheet.getRow(2).getCell(4).numFmt, '0.00%')
  assert.equal(topSheet.getRow(2).getCell(6).value, 120)
  assert.equal(topSheet.getRow(2).getCell(6).numFmt, '0.00')

  const wbNoTgi = buildPortraitWorkbook(makeWorkbookFixture(false))
  assert.deepEqual(wbNoTgi.worksheets.map(w => w.name), ['人群概览', '属性分布', '属性交叉分布', '用户行为分布'])
  const noTgiHeader = wbNoTgi.getWorksheet('属性分布').getRow(1)
  const noTgiHeaders = []
  noTgiHeader.eachCell({ includeEmpty: true }, c => noTgiHeaders.push(c.value))
  assert.ok(!noTgiHeaders.some(h => String(h).endsWith('·TGI')), 'tgiEnabled=false 时不输出 TGI 列')
})

test('F4. UserPortraitDownloadProcessor.process 成功：真实读流验证 Excel 字节流上传并更新状态 2', async () => {
  const redis = createFakeRedis()
  const recordService = createFakeRecordService()
  const minio = {
    uploaded: [],
    presignedKeys: [],
    async uploadStream(stream, fileName, contentType) {
      let bytes = 0
      for await (const chunk of stream) bytes += chunk.length
      assert.ok(bytes > 100, `上传流必须有真实 Excel 字节，实际 ${bytes}`)
      minio.uploaded.push({ fileName, contentType, bytes })
      return 'exports/mock.xlsx'
    },
    async getPresignedDownloadUrl(fileKey) {
      minio.presignedKeys.push(fileKey)
      return 'https://example.com/dl.xlsx'
    },
  }
  const fixture = makeWorkbookFixture(true)
  const portraitMock = {
    calls: [],
    async query(...args) {
      const [req, user, settings] = args
      portraitMock.calls.push({ req: clone(req), user: clone(user), settings: clone(settings) })
      return clone(fixture)
    },
  }
  const reportMock = {
    snapshotCalls: [],
    async getResultSnapshot(id) {
      reportMock.snapshotCalls.push(id)
      return clone(fixture)
    },
  }
  const processor = new UserPortraitDownloadProcessor(redis, minio, portraitMock, reportMock, recordService)
  const taskId = 'task-success-1'
  const jobData = {
    taskId,
    createTime: Date.now() - 3000,
    initiator: { userId: 1, username: 'alice' },
    request: { target: { type: 'RULE', rule: makeRule() }, dimensions: [cityDim] },
  }
  await redis.set(PORTRAIT_DOWNLOAD_TASK_KEY + taskId, { ...jobData, status: 'RUNNING' }, 86400)

  await processor.process({ data: jobData })

  assert.equal(minio.uploaded.length, 1)
  assert.equal(minio.uploaded[0].contentType, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.match(minio.uploaded[0].fileName, /^portrait_\d{8}_\d{6}_task-success-1\.xlsx$/)
  assert.deepEqual(minio.presignedKeys, ['exports/mock.xlsx'])

  const stored = await redis.get(PORTRAIT_DOWNLOAD_TASK_KEY + taskId)
  assert.equal(stored.status, 'SUCCESS')
  assert.equal(stored.downloadUrl, 'https://example.com/dl.xlsx')
  assert.equal(stored.fileKey, 'exports/mock.xlsx')
  assert.equal(recordService.statusCalls.length, 1)
  assert.equal(recordService.statusCalls[0][0], taskId)
  assert.equal(recordService.statusCalls[0][1], 2)
  assert.equal(recordService.statusCalls[0][2], fixture.results.length)
  assert.equal(portraitMock.calls.length, 1)
  assert.equal(portraitMock.calls[0].settings?.max_execution_time, 180, '导出 Worker 现算 query 必须传 max_execution_time=180')
  assert.equal(reportMock.snapshotCalls.length, 0)

  // reportId 分支走 getResultSnapshot 不走 portraitService.query
  const taskId2 = 'task-report-2'
  const jobData2 = {
    taskId: taskId2,
    createTime: Date.now(),
    initiator: { userId: 2, username: 'bob' },
    reportId: 'rep-123',
  }
  await processor.process({ data: jobData2 })
  assert.deepEqual(reportMock.snapshotCalls, ['rep-123'])
  assert.equal(portraitMock.calls.length, 1, 'reportId 分支不应调用 portraitService.query')
  assert.equal((await redis.get(PORTRAIT_DOWNLOAD_TASK_KEY + taskId2)).status, 'SUCCESS')
})

test('F5. UserPortraitDownloadProcessor.process 失败：Redis 置 FAIL、记录状态 3 并抛出错误', async () => {
  const redis = createFakeRedis()
  const recordService = createFakeRecordService()
  const minio = { uploadStream: async () => 'never', getPresignedDownloadUrl: async () => 'never' }
  const portraitMock = {
    async query() {
      throw new Error('query fail')
    },
  }
  const reportMock = { getResultSnapshot: async () => makeWorkbookFixture(true) }
  const processor = new UserPortraitDownloadProcessor(redis, minio, portraitMock, reportMock, recordService)
  const taskId = 'task-fail-1'
  const jobData = {
    taskId,
    createTime: Date.now() - 1000,
    initiator: { userId: 1, username: 'alice' },
    request: { target: { type: 'RULE', rule: makeRule() }, dimensions: [cityDim] },
  }
  await redis.set(PORTRAIT_DOWNLOAD_TASK_KEY + taskId, { ...jobData, status: 'RUNNING', downloadUrl: 'stale' }, 86400)
  await assert.rejects(processor.process({ data: jobData }), /query fail/)

  const stored = await redis.get(PORTRAIT_DOWNLOAD_TASK_KEY + taskId)
  assert.equal(stored.status, 'FAIL')
  assert.equal(stored.downloadUrl, undefined, '失败时覆盖写入的 Redis 对象不应残留旧 downloadUrl')
  assert.equal(recordService.statusCalls.length, 1)
  assert.equal(recordService.statusCalls[0][1], 3)
  assert.match(recordService.statusCalls[0][3], /query fail/)
})

// ---------- G. 路由、权限装饰器与 Nest DI 元数据自检 ----------

test('G1. Controller 路由前缀、23 个路由无重复、权限装饰器与委托调用正确', async () => {
  const ctrlPath = Reflect.getMetadata(PATH_METADATA, UserPortraitController)
  assert.equal(ctrlPath, '/user-analysis/portrait')

  const expectedView = [
    ['POST', '/audience/estimate'],
    ['POST', '/audience/users'],
    ['POST', '/segment/list'],
    ['POST', '/segment/detail'],
    ['POST', '/segment/create'],
    ['POST', '/segment/update'],
    ['POST', '/segment/refresh'],
    ['POST', '/segment/delete'],
    ['POST', '/query'],
    ['POST', '/template/list'],
    ['POST', '/template/detail'],
    ['POST', '/template/create'],
    ['POST', '/template/update'],
    ['POST', '/template/delete'],
    ['POST', '/report/save'],
    ['POST', '/report/list'],
    ['POST', '/report/detail'],
    ['POST', '/report/update'],
    ['POST', '/report/recalculate'],
    ['POST', '/report/delete'],
  ]
  const expectedExport = [
    ['POST', '/download'],
    ['POST', '/download/task'],
  ]
  const expectedGet = [['GET', '/apps']]

  const methodMap = { GET: mod.RequestMethod.GET, POST: mod.RequestMethod.POST }
  const routes = []
  for (const [verb, path] of [...expectedView, ...expectedExport, ...expectedGet]) {
    const found = []
    for (const name of Object.getOwnPropertyNames(UserPortraitController.prototype)) {
      if (name === 'constructor') continue
      const fn = UserPortraitController.prototype[name]
      if (Reflect.getMetadata(PATH_METADATA, fn) === path && Reflect.getMetadata(METHOD_METADATA, fn) === methodMap[verb]) {
        found.push({ name, fn })
      }
    }
    assert.equal(found.length, 1, `路由 ${verb} ${path} 应恰好匹配 1 个方法，实际 ${found.length}`)
    const requiredPerms = Reflect.getMetadata('probe-x:required-permissions', found[0].fn)
    assert.deepEqual(requiredPerms, [path.startsWith('/download') ? 'data:analysis:export' : 'data:analysis:view'], `${path} 权限装饰器不正确`)
    routes.push(`${verb} ${path} -> ${found[0].name}`)
  }

  // 反向确保 prototype 上没有遗漏的未测路由方法（除私有 logAccess 外）
  const businessMethods = Object.getOwnPropertyNames(UserPortraitController.prototype)
    .filter(n => n !== 'constructor' && Reflect.getMetadata(PATH_METADATA, UserPortraitController.prototype[n]) !== undefined)
  assert.equal(businessMethods.length, 23, `Controller 应有 23 个带路径装饰器的方法（1 GET + 22 POST），实际 ${businessMethods.length}`)

  // 抽查委托调用与访问日志 fire-and-forget（即使 recordAccess reject 也不影响主流程）
  const calls = []
  const recordService = {
    accessCalls: [],
    async recordAccess(...args) {
      recordService.accessCalls.push(args)
      return Promise.reject(new Error('log sink down'))
    },
  }
  const fakeSvc = new Proxy({}, {
    get: (_, prop) => async (...args) => {
      calls.push({ prop, args })
      return { ok: true }
    },
  })
  const controller = new UserPortraitController(fakeSvc, fakeSvc, fakeSvc, fakeSvc, fakeSvc, fakeSvc, recordService)
  const fakeReq = { ip: '127.0.0.1', headers: { 'user-agent': 'unit-test' } }
  const queryMethod = Object.getOwnPropertyNames(UserPortraitController.prototype).find(n => {
    return Reflect.getMetadata(PATH_METADATA, UserPortraitController.prototype[n]) === '/query'
  })
  await controller[queryMethod]({ target: { type: 'RULE' } }, userA, fakeReq)
  await new Promise(r => setTimeout(r, 5))
  assert.equal(recordService.accessCalls.length, 1)
  assert.equal(recordService.accessCalls[0][1], 'api_call')
  assert.match(recordService.accessCalls[0][2], /\/user-analysis\/portrait\//)
  assert.deepEqual(calls[0].args[0], { target: { type: 'RULE' } })
  assert.deepEqual(calls[0].args[1], userA)

  // 找到 /download/task 方法调用确认传递 body?.taskId
  const dlTaskMethod = Object.getOwnPropertyNames(UserPortraitController.prototype).find(n => {
    const fn = UserPortraitController.prototype[n]
    return Reflect.getMetadata(PATH_METADATA, fn) === '/download/task'
  })
  await controller[dlTaskMethod]({ taskId: 'task-xyz' }, userA, fakeReq)
  const lastCall = calls[calls.length - 1]
  assert.equal(lastCall.args[0], 'task-xyz')
  assert.deepEqual(lastCall.args[1], userA)
})

test('G2. 所有 Service/Processor/Controller 构造器 design:paramtypes 顺序与 Module DI 声明符合冻结签名', () => {
  const paramNames = cls => (Reflect.getMetadata('design:paramtypes', cls) || []).map(t => (t && t.name) || String(t))
  assert.deepEqual(paramNames(PortraitMetadataService), ['ClickHouseService', 'UserPropertyAnalysisService', 'Repository'])
  assert.deepEqual(paramNames(UserPortraitAudienceService), ['ClickHouseService', 'PortraitMetadataService', 'Repository', 'AuthorizationService'])
  assert.deepEqual(paramNames(UserPortraitSegmentService), ['Repository', 'ClickHouseService', 'RedisService', 'AuthorizationService', 'PortraitMetadataService'])
  assert.deepEqual(paramNames(UserPortraitService), ['ClickHouseService', 'UserPortraitAudienceService'])
  assert.deepEqual(paramNames(UserPortraitTemplateService), ['Repository', 'AuthorizationService'])
  assert.deepEqual(paramNames(UserPortraitReportService), ['Repository', 'AuthorizationService', 'UserPortraitService'])
  const exportParamNames = paramNames(UserPortraitExportService)
  assert.equal(exportParamNames.length, 5)
  assert.deepEqual([exportParamNames[0], exportParamNames[2], exportParamNames[3], exportParamNames[4]], ['RedisService', 'DataAnalysisRecordService', 'UserPortraitReportService', 'AuthorizationService'])
  assert.ok(['Object', 'Queue'].includes(exportParamNames[1]))
  assert.deepEqual(paramNames(UserPortraitDownloadProcessor), ['RedisService', 'MinioService', 'UserPortraitService', 'UserPortraitReportService', 'DataAnalysisRecordService'])
  assert.deepEqual(paramNames(UserPortraitController), [
    'UserPortraitAudienceService',
    'UserPortraitSegmentService',
    'UserPortraitService',
    'UserPortraitTemplateService',
    'UserPortraitReportService',
    'UserPortraitExportService',
    'DataAnalysisRecordService',
  ])

  const injectRepos = cls => {
    const selfDeps = Reflect.getMetadata(SELF_DECLARED_DEPS_METADATA, cls) || []
    return selfDeps.map(d => d.index).sort((a, b) => a - b)
  }
  assert.ok(injectRepos(UserPortraitExportService).includes(1), 'ExportService 第 2 个参数应由 @InjectQueue 注入')

  const providers = Reflect.getMetadata('providers', UserPortraitModule) || []
  const providerNames = providers.map(p => (p && p.name) || String(p))
  for (const expected of [
    'UserPropertyAnalysisService',
    'PortraitMetadataService',
    'UserPortraitAudienceService',
    'UserPortraitSegmentService',
    'UserPortraitService',
    'UserPortraitTemplateService',
    'UserPortraitReportService',
    'UserPortraitExportService',
    'UserPortraitDownloadProcessor',
    'DataAnalysisRecordService',
  ]) {
    assert.ok(providerNames.includes(expected), `Module providers 缺少 ${expected}`)
  }
  assert.ok(!providerNames.includes('AuthorizationService'), 'AuthorizationService 由全局模块提供，不应在本模块重复声明')
  assert.ok(!providerNames.includes('RedisService'), 'RedisService 由全局模块提供，不应在本模块重复声明')
  assert.deepEqual(Reflect.getMetadata('controllers', UserPortraitModule), [UserPortraitController])
  assert.ok((Reflect.getMetadata('exports', UserPortraitModule) || []).includes(UserPortraitService))

  const { getRepositoryToken } = require('@nestjs/typeorm')
  const { getQueueToken } = require('@nestjs/bullmq')
  const backendCommon = require('@probe-x/shared-utils/src/lib/backend-common')
  const imports = Reflect.getMetadata('imports', UserPortraitModule) || []
  const importedProviderTokens = new Set()
  for (const imp of imports) {
    if (imp && Array.isArray(imp.providers)) {
      for (const p of imp.providers) {
        importedProviderTokens.add(typeof p === 'function' ? p : p && p.provide)
      }
    }
  }
  for (const entity of [
    backendCommon.UserPortraitSegmentEntity,
    backendCommon.UserPortraitTemplateEntity,
    backendCommon.UserPortraitReportEntity,
    backendCommon.MetaPropertyEntity,
    backendCommon.DataAnalysisTaskLogEntity,
    backendCommon.DataAnalysisQueryStatsEntity,
    backendCommon.DataAnalysisExportLogEntity,
    backendCommon.DataAnalysisAccessStatsEntity,
  ]) {
    assert.ok(
      importedProviderTokens.has(getRepositoryToken(entity)),
      `TypeOrmModule.forFeature 缺少实体仓储：${entity.name}`,
    )
  }
  assert.ok(importedProviderTokens.has(getQueueToken(mod.PORTRAIT_DOWNLOAD_QUEUE)), 'BullModule.registerQueue 队列 token 已注册')
  const importNames = imports.map(i => (i && i.module ? i.module.name : i && i.name))
  assert.ok(importNames.includes('ClickHouseModule') && importNames.includes('MinIOModule'))

  const appModuleSrc = readFileSync(resolve(rootDir, 'apps/data-dashboard-api-service/src/app.module.ts'), 'utf8')
  assert.match(appModuleSrc, /UserPortraitModule/)
  assert.match(appModuleSrc, /UserAnalysisModule,\s*\n\s*UserPortraitModule,/, 'UserPortraitModule 应紧跟在 UserAnalysisModule 之后')
})

async function main() {
  let passed = 0
  const filter = process.env.PORTRAIT_TEST_FILTER ? new RegExp(process.env.PORTRAIT_TEST_FILTER) : null
  for (const c of cases) {
    if (filter && !filter.test(c.name)) continue
    try {
      await c.fn()
      passed++
      console.log(`✓ ${c.name}`)
    } catch (err) {
      console.error(`✗ ${c.name}`)
      throw err
    }
  }
  console.log(`\n用户群画像后端接口测试全部 ${passed} 个用例通过`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
