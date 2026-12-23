const assert = require('node:assert/strict')
const { execFileSync, execSync } = require('node:child_process')
const { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } = require('node:fs')
const { resolve } = require('node:path')

require('reflect-metadata')
require('ts-node').register({
  transpileOnly: true,
  skipProject: true,
  compilerOptions: {
    target: 'ES2020',
    module: 'CommonJS',
    moduleResolution: 'node',
    experimentalDecorators: true,
    emitDecoratorMetadata: true,
    esModuleInterop: true,
  },
})

const rootDir = resolve(__dirname, '..')
const tmpDir = resolve(rootDir, 'tmp')
mkdirSync(tmpDir, { recursive: true })

const PORTRAIT_CONSTANTS = {
  MAX_PORTRAIT_COMPARISONS: 5,
  MAX_PORTRAIT_PROPERTY_DIMENSIONS: 12,
  MAX_PORTRAIT_CROSS_DIMENSIONS: 1,
  MAX_PORTRAIT_BEHAVIOR_DIMENSIONS: 6,
  MAX_PORTRAIT_NUMERIC_BUCKETS: 20,
  MAX_PORTRAIT_RETURNED_BUCKETS: 100,
  MAX_PORTRAIT_CROSS_AXIS_BUCKETS: 15,
  MAX_PORTRAIT_CROSS_AXIS_LIMIT: 50,
  DEFAULT_PORTRAIT_TOP_N: 20,
  PORTRAIT_LOW_SAMPLE_THRESHOLD: 30,
}

function runTsc(files) {
  const tscBin = require.resolve('typescript/bin/tsc')
  const args = [
    tscBin,
    '--noEmit',
    '--strict',
    '--skipLibCheck',
    '--target', 'ES2020',
    '--module', 'commonjs',
    '--esModuleInterop',
    '--moduleResolution', 'node',
    ...files,
  ]
  try {
    execFileSync(process.execPath, args, { cwd: rootDir, stdio: 'pipe', encoding: 'utf8' })
  } catch (err) {
    throw new Error(`tsc 类型检查失败:\n${err.stdout || ''}${err.stderr || ''}`)
  }
}

function extractCreateTable(sql, tableName) {
  const re = new RegExp(`CREATE TABLE IF NOT EXISTS\\s+(?:\`?probe_x\`?\\.)?\`?${tableName}\`?\\s*\\([\\s\\S]*?;`, 'i')
  const match = sql.match(re)
  return match ? match[0] : null
}

function assertColumnInDdl(block, columnName) {
  const re = new RegExp(`\\n\\s*\`?${columnName}\`?\\s+[A-Z]`, 'i')
  assert.match(block, re, `DDL 缺少列定义 ${columnName}`)
}

function checkMysqlTable({ entityClass, tableName, entityFile, expectedColumns, columnChecks, expectedIndices }) {
  assert.equal(typeof entityClass, 'function', `${entityFile} 未导出类`)

  const { getMetadataArgsStorage } = require('typeorm')
  const storage = getMetadataArgsStorage()
  const tables = storage.tables.filter(t => t.target === entityClass)
  assert.equal(tables.length, 1, `${entityClass.name} 应有且仅有一个 @Entity`)
  assert.equal(tables[0].name, tableName, `${entityClass.name} 表名应为 ${tableName}`)

  const columns = storage.columns.filter(c => c.target === entityClass)
  const dbColumnNames = columns.map(c => c.options.name || c.propertyName)
  assert.deepEqual([...dbColumnNames].sort(), [...expectedColumns].sort(), `${tableName} 列集合与约定不一致`)

  for (const col of columns) {
    const dbName = col.options.name || col.propertyName
    const rule = columnChecks[dbName]
    if (!rule) continue
    if (rule.type !== undefined) assert.equal(col.options.type, rule.type, `${tableName}.${dbName} type 不符`)
    if (rule.length !== undefined) assert.equal(col.options.length, rule.length, `${tableName}.${dbName} length 不符`)
    if (rule.nullable !== undefined) assert.equal(Boolean(col.options.nullable), rule.nullable, `${tableName}.${dbName} nullable 不符`)
    if (rule.default !== undefined) assert.deepEqual(col.options.default, rule.default, `${tableName}.${dbName} default 不符`)
  }

  const indices = storage.indices.filter(i => i.target === entityClass)
  for (const expected of expectedIndices) {
    const found = indices.some(i => i.unique === expected.unique
      && Array.isArray(i.columns)
      && i.columns.length === expected.columns.length
      && expected.columns.every((c, idx) => i.columns[idx] === c))
    assert.ok(found, `${tableName} 缺少索引 ${JSON.stringify(expected)}，实际索引: ${JSON.stringify(indices.map(i => ({ columns: i.columns, unique: i.unique })))}`)
  }

  const mysqlMigration = readFileSync(resolve(rootDir, 'scripts/migrations/20261222-user-group-portrait-mysql.sql'), 'utf8')
  const initDb = readFileSync(resolve(rootDir, 'scripts/init-db.sql'), 'utf8')
  assert.match(mysqlMigration, /CREATE DATABASE IF NOT EXISTS\s+`?probe_x`?/i)
  assert.match(mysqlMigration, /USE\s+`?probe_x`?\s*;/i)

  const migrationBlock = extractCreateTable(mysqlMigration, tableName)
  const initDbBlock = extractCreateTable(initDb, tableName)
  assert.ok(migrationBlock, `mysql 迁移 SQL 缺少 ${tableName} 的 CREATE TABLE IF NOT EXISTS`)
  assert.ok(initDbBlock, `init-db.sql 缺少 ${tableName} 的 CREATE TABLE IF NOT EXISTS`)
  assert.equal(migrationBlock, initDbBlock, `${tableName} 在迁移 SQL 与 init-db.sql 中的建表语句应完全一致`)
  assert.match(migrationBlock, /ENGINE\s*=\s*InnoDB/i)
  assert.match(migrationBlock, /utf8mb4/i)
  for (const dbName of expectedColumns) assertColumnInDdl(migrationBlock, dbName)
  assert.match(migrationBlock, /UNIQUE\s+(?:KEY|INDEX)/i)
  for (const expected of expectedIndices) {
    const colListRe = new RegExp(`\\(\\s*${expected.dbColumns.map(c => `\`?${c}\`?`).join('\\s*,\\s*')}\\s*\\)`)
    assert.match(migrationBlock, colListRe, `${tableName} DDL 缺少索引列组合 ${expected.dbColumns.join(', ')}`)
  }
}

async function main() {
  // 1. 打包 portrait.ts 并断言运行时导出（只有常量有运行时值，interface/type 编译后不存在）
  const portraitEntry = 'libs/shared-types/src/lib/types/request/user-analysis/portrait.ts'
  const portraitBundle = resolve(tmpDir, '.user-portrait-contract.bundle.cjs')
  execSync(
    `npx esbuild ${portraitEntry} --bundle --platform=node --format=cjs --tsconfig=libs/shared-types/tsconfig.json --outfile=tmp/.user-portrait-contract.bundle.cjs`,
    { cwd: rootDir, stdio: 'inherit' },
  )
  const portraitExports = require(portraitBundle)
  assert.deepEqual(
    Object.keys(portraitExports).sort(),
    Object.keys(PORTRAIT_CONSTANTS).sort(),
    'portrait.ts 运行时导出应恰好是 10 个常量（interface/type 不产生运行时导出）',
  )
  for (const [name, value] of Object.entries(PORTRAIT_CONSTANTS)) {
    assert.equal(portraitExports[name], value, `portrait.ts 常量 ${name} 值不符`)
  }

  // 2. 打包 shared-types 总 barrel，验证无导出冲突且运行时枚举/常量齐全
  const indexBundle = resolve(tmpDir, '.user-portrait-shared-types.bundle.cjs')
  execSync(
    'npx esbuild libs/shared-types/src/index.ts --bundle --platform=node --format=cjs --tsconfig=libs/shared-types/tsconfig.json --outfile=tmp/.user-portrait-shared-types.bundle.cjs',
    { cwd: rootDir, stdio: 'inherit' },
  )
  const sharedTypes = require(indexBundle)
  assert.equal(sharedTypes.BehaviorAggregator.DID, 'DID')
  assert.equal(sharedTypes.BehaviorAggregator.DID_NOT, 'DID_NOT')
  assert.equal(sharedTypes.BehaviorAggregator.COUNT, 'COUNT')
  assert.equal(sharedTypes.BehaviorAggregator.SUM, 'SUM')
  assert.equal(sharedTypes.SegmentConditionType.BEHAVIOR, 'BEHAVIOR')
  assert.equal(sharedTypes.SegmentConditionType.PROPERTY, 'PROPERTY')
  assert.equal(sharedTypes.ConditionLogic.AND, 'AND')
  assert.equal(sharedTypes.ConditionLogic.OR, 'OR')
  for (const [name, value] of Object.entries(PORTRAIT_CONSTANTS)) {
    assert.equal(sharedTypes[name], value, `shared-types barrel 常量 ${name} 值不符`)
  }

  // 3. 用 TypeScript 编译器真实检查 portrait.ts、barrel 与全部导出类型/DTO 字段契约
  runTsc([
    'libs/shared-types/src/lib/types/request/user-analysis/portrait.ts',
    'libs/shared-types/src/index.ts',
  ])
  const probeFile = resolve(tmpDir, '.user-portrait-type-probe.ts')
  writeFileSync(probeFile, buildTypeProbe(), 'utf8')
  try {
    runTsc(['tmp/.user-portrait-type-probe.ts'])
  } finally {
    if (existsSync(probeFile)) unlinkSync(probeFile)
  }

  // 4. 实体模块真实可加载 + TypeORM getMetadataArgsStorage() 元数据与 DDL 一致
  const entityBarrel = require(resolve(rootDir, 'libs/shared-utils/src/lib/backend-common/entity/index.ts'))
  const entityBarrelSource = readFileSync(
    resolve(rootDir, 'libs/shared-utils/src/lib/backend-common/entity/index.ts'),
    'utf8',
  )
  for (const fileStem of ['UserPortraitSegment.entity', 'UserPortraitTemplate.entity', 'UserPortraitReport.entity']) {
    assert.match(
      entityBarrelSource,
      new RegExp(`export\\s+\\*\\s+from\\s+['"]\\./${fileStem.replace('.', '\\.')}`),
      `entity/index.ts 缺少 ${fileStem} 导出`,
    )
  }

  const baseTimeIndices = [
    { columns: ['isDeleted', 'scope'], dbColumns: ['is_deleted', 'scope'], unique: false },
    { columns: ['creatorId', 'isDeleted'], dbColumns: ['creator_id', 'is_deleted'], unique: false },
  ]
  const baseColumns = {
    id: { type: 'bigint' },
    name: { type: 'varchar', length: 200, nullable: false },
    description: { type: 'varchar', length: 500, nullable: true },
    scope: { type: 'varchar', length: 20, nullable: false, default: 'PERSONAL' },
    creator_id: { type: 'int', nullable: false },
    creator_name: { type: 'varchar', length: 100, nullable: false },
    is_deleted: { type: 'boolean', nullable: false, default: false },
    create_time: { type: 'datetime', nullable: false },
    update_time: { type: 'datetime', nullable: false },
  }
  const baseExpectedDbColumns = [
    'id', 'name', 'description', 'scope', 'creator_id', 'creator_name', 'is_deleted', 'create_time', 'update_time',
  ]

  assert.ok(entityBarrel.UserPortraitSegmentEntity, 'barrel 未导出 UserPortraitSegmentEntity')
  assert.equal(entityBarrel.UserPortraitSegmentEntity.name, 'UserPortraitSegmentEntity')
  checkMysqlTable({
    entityClass: entityBarrel.UserPortraitSegmentEntity,
    tableName: 'user_portrait_segment',
    entityFile: 'UserPortraitSegment.entity.ts',
    expectedColumns: [
      ...baseExpectedDbColumns,
      'segment_id', 'app_id', 'rule_json', 'status', 'total_users', 'snapshot_id',
      'data_end_date', 'calculated_at', 'last_error',
    ],
    columnChecks: {
      ...baseColumns,
      segment_id: { type: 'varchar', length: 64, nullable: false },
      app_id: { type: 'varchar', length: 64, nullable: true },
      rule_json: { type: 'json', nullable: false },
      status: { type: 'varchar', length: 20, nullable: false, default: 'READY' },
      total_users: { type: 'bigint', nullable: false, default: 0 },
      snapshot_id: { type: 'varchar', length: 64, nullable: true },
      data_end_date: { type: 'date', nullable: true },
      calculated_at: { type: 'datetime', nullable: true },
      last_error: { type: 'text', nullable: true },
    },
    expectedIndices: [
      { columns: ['segmentId'], dbColumns: ['segment_id'], unique: true },
      ...baseTimeIndices,
      { columns: ['status'], dbColumns: ['status'], unique: false },
    ],
  })

  assert.ok(entityBarrel.UserPortraitTemplateEntity, 'barrel 未导出 UserPortraitTemplateEntity')
  assert.equal(entityBarrel.UserPortraitTemplateEntity.name, 'UserPortraitTemplateEntity')
  checkMysqlTable({
    entityClass: entityBarrel.UserPortraitTemplateEntity,
    tableName: 'user_portrait_template',
    entityFile: 'UserPortraitTemplate.entity.ts',
    expectedColumns: [...baseExpectedDbColumns, 'template_id', 'config_json'],
    columnChecks: {
      ...baseColumns,
      template_id: { type: 'varchar', length: 64, nullable: false },
      config_json: { type: 'json', nullable: false },
    },
    expectedIndices: [
      { columns: ['templateId'], dbColumns: ['template_id'], unique: true },
      ...baseTimeIndices,
    ],
  })

  assert.ok(entityBarrel.UserPortraitReportEntity, 'barrel 未导出 UserPortraitReportEntity')
  assert.equal(entityBarrel.UserPortraitReportEntity.name, 'UserPortraitReportEntity')
  checkMysqlTable({
    entityClass: entityBarrel.UserPortraitReportEntity,
    tableName: 'user_portrait_report',
    entityFile: 'UserPortraitReport.entity.ts',
    expectedColumns: [
      ...baseExpectedDbColumns,
      'report_id', 'request_json', 'result_json', 'crowd_snapshot_json', 'data_as_of',
    ],
    columnChecks: {
      ...baseColumns,
      report_id: { type: 'varchar', length: 64, nullable: false },
      request_json: { type: 'json', nullable: false },
      result_json: { type: 'json', nullable: false },
      crowd_snapshot_json: { type: 'json', nullable: true },
      data_as_of: { type: 'datetime', nullable: false },
    },
    expectedIndices: [
      { columns: ['reportId'], dbColumns: ['report_id'], unique: true },
      ...baseTimeIndices,
    ],
  })

  // 5. ClickHouse DDL：排序键正确且建表语句块内无 TTL
  const chMigration = readFileSync(
    resolve(rootDir, 'scripts/migrations/20261222-user-group-portrait-clickhouse.sql'),
    'utf8',
  )
  const chInit = readFileSync(resolve(rootDir, 'scripts/init-clickhouse.sql'), 'utf8')
  for (const [label, sql] of [['clickhouse 迁移 SQL', chMigration], ['init-clickhouse.sql', chInit]]) {
    const block = extractCreateTable(sql, 'user_portrait_segment_members')
    assert.ok(block, `${label} 缺少 user_portrait_segment_members 的 CREATE TABLE IF NOT EXISTS`)
    assert.match(block, /ORDER BY\s*\(\s*segment_id\s*,\s*snapshot_id\s*,\s*user_id\s*\)/, `${label} 排序键不符`)
    assert.match(block, /ENGINE\s*=\s*MergeTree\(\)/i, `${label} 引擎应为 MergeTree`)
    assert.doesNotMatch(block, /\bTTL\b/i, `${label} user_portrait_segment_members 严禁设置 TTL`)
    for (const col of ['segment_id', 'snapshot_id', 'app_id', 'user_id', 'web_site', 'created_at']) {
      assertColumnInDdl(block, col)
    }
  }

  // 6. ClickHouseService.executeDDL 真实实例参数透传
  const { ClickHouseService } = require(resolve(rootDir, 'libs/shared-utils/src/lib/backend-common/modules/clickhouse/clickhouse.service.ts'))
  const calls = []
  const mockClient = {
    async command(options) {
      calls.push(options)
      return { ok: true, callIndex: calls.length }
    },
  }
  const service = new ClickHouseService(mockClient)
  const firstResult = await service.executeDDL('SELECT 1')
  assert.deepEqual(firstResult, { ok: true, callIndex: 1 })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].query, 'SELECT 1')
  assert.equal(calls[0].query_params, undefined, 'executeDDL 未传 params 时 query_params 应为 undefined')

  const secondResult = await service.executeDDL('INSERT INTO t VALUES ({v:String})', { v: 'x' })
  assert.deepEqual(secondResult, { ok: true, callIndex: 2 })
  assert.equal(calls.length, 2)
  assert.equal(calls[1].query, 'INSERT INTO t VALUES ({v:String})')
  assert.deepEqual(calls[1].query_params, { v: 'x' })
  assert.equal(calls[1].clickhouse_settings, undefined)

  const thirdResult = await service.executeDDL('SELECT 1', undefined, { max_execution_time: 180 })
  assert.deepEqual(thirdResult, { ok: true, callIndex: 3 })
  assert.equal(calls[2].query, 'SELECT 1')
  assert.equal(calls[2].query_params, undefined)
  assert.deepEqual(calls[2].clickhouse_settings, { max_execution_time: 180 })

  const fourthResult = await service.executeDDL('INSERT INTO t VALUES ({v:String})', { v: 'y' }, { max_execution_time: 180 })
  assert.deepEqual(fourthResult, { ok: true, callIndex: 4 })
  assert.deepEqual(calls[3].query_params, { v: 'y' })
  assert.deepEqual(calls[3].clickhouse_settings, { max_execution_time: 180 })

  console.log('用户群画像共享类型、实体、DDL 与 ClickHouseService 契约测试通过')
}

function buildTypeProbe() {
  return `
import {
  AggregatorCompareType,
  BehaviorAggregator,
  ConditionLogic,
  MetaPropertyType,
  SegmentConditionType,
} from '../libs/shared-types/src'
import type { IAttributionAnalysisFilter } from '../libs/shared-types/src'
import type {
  PortraitScope,
  PortraitChartType,
  PortraitViewMode,
  PortraitSortRule,
  PortraitNumericMode,
  PortraitFeatureBucketKind,
  IPortraitBehaviorCondition,
  IPortraitPropertyCondition,
  IPortraitRuleCondition,
  IPortraitRuleGroup,
  IPortraitAudienceRule,
  PortraitAudienceSource,
  PortraitTgiBaselineSource,
  IPortraitNumericGrouping,
  IPortraitValueGrouping,
  IPortraitCardDisplayConfig,
  IPortraitDimensionBase,
  IPortraitPropertyDimension,
  IPortraitCrossDimension,
  IPortraitBehaviorDimensionBase,
  IPortraitBehaviorDimension,
  PortraitDimensionConfig,
  IPortraitQueryReq,
  IPortraitBucketDef,
  IPortraitMetricValue,
  IPortraitCrowdSeries,
  IPortraitDimensionResult,
  IPortraitCrowdSummary,
  IPortraitQueryRes,
  IPortraitFeature,
  IUserPortraitAppItem,
  IAudienceEstimateReq,
  IAudienceEstimateRes,
  IAudienceUsersReq,
  IPortraitAudienceUser,
  IAudienceUsersRes,
  IPortraitDownloadReq,
  IPortraitSegmentItem,
  IPortraitSegmentListReq,
  IPortraitSegmentListRes,
  IPortraitSegmentDetailReq,
  IPortraitSegmentCreateReq,
  IPortraitSegmentUpdateReq,
  IPortraitSegmentRefreshReq,
  IPortraitSegmentDeleteReq,
  IPortraitTemplateConfig,
  IPortraitTemplateItem,
  IPortraitTemplateDetail,
  IPortraitTemplateListReq,
  IPortraitTemplateListRes,
  IPortraitTemplateDetailReq,
  IPortraitTemplateCreateReq,
  IPortraitTemplateUpdateReq,
  IPortraitTemplateDeleteReq,
  IPortraitReportItem,
  IPortraitReportDetail,
  IPortraitReportListReq,
  IPortraitReportListRes,
  IPortraitReportDetailReq,
  IPortraitReportSaveReq,
  IPortraitReportUpdateReq,
  IPortraitReportRecalculateReq,
  IPortraitReportDeleteReq,
} from '../libs/shared-types/src'

const filter: IAttributionAnalysisFilter = {
  propertyName: 'channel',
  propertyType: MetaPropertyType.STRING,
  propertyValue: 'organic',
  compareType: 'EQUAL',
}

const scope: PortraitScope = 'PUBLIC'
const chartType: PortraitChartType = 'COLUMN'
const viewMode: PortraitViewMode = 'MERGED'
const sortRule: PortraitSortRule = 'TGI_DESC'
const numericMode: PortraitNumericMode = 'DISCRETE'
const bucketKind: PortraitFeatureBucketKind = 'RANGE'
void [scope, chartType, viewMode, sortRule, numericMode, bucketKind]

const behaviorCondition: IPortraitBehaviorCondition = {
  type: SegmentConditionType.BEHAVIOR,
  eventName: 'purchase',
  filters: [filter],
  aggregator: BehaviorAggregator.SUM,
  metricPropertyName: 'amount',
  compareType: AggregatorCompareType.GTE,
  compareValue: 10,
  timeRange: ['2026-12-01', '2026-12-21'],
}
const propertyCondition: IPortraitPropertyCondition = { type: SegmentConditionType.PROPERTY, filter }
const ruleCondition: IPortraitRuleCondition = behaviorCondition
const ruleGroup: IPortraitRuleGroup = { logic: ConditionLogic.AND, conditions: [ruleCondition, propertyCondition] }
const audienceRule: IPortraitAudienceRule = { conditionGroups: [ruleGroup], appId: 'app-1', profileAsOf: '2026-12-21' }
const ruleSource: PortraitAudienceSource = { type: 'RULE', rule: audienceRule }
const segmentSource: PortraitAudienceSource = { type: 'SEGMENT', segmentId: 'seg-1' }
const baseline: PortraitTgiBaselineSource = { type: 'ALL' }
const baseline2: PortraitTgiBaselineSource = segmentSource
void [baseline, baseline2]

const display: IPortraitCardDisplayConfig = {
  chartType: 'BAR', viewMode: 'INDEPENDENT', sortRule: 'RATIO_DESC', topN: 20, showTgi: true, metricMode: 'TGI',
}
const numericGrouping: IPortraitNumericGrouping = { numericMode: 'CUSTOM', numericBuckets: [{ min: 0, max: 10 }] }
const valueGrouping: IPortraitValueGrouping = { ...numericGrouping, dateGranularity: 'WEEK' }
const dimBase: IPortraitDimensionBase = { id: 'd0', title: 't', profileAsOf: '2026-12-21', display }

const propDim: IPortraitPropertyDimension = {
  ...dimBase, kind: 'PROPERTY', ...valueGrouping, propertyName: 'city', propertyType: MetaPropertyType.STRING,
}
const crossDim: IPortraitCrossDimension = {
  ...dimBase,
  kind: 'CROSS',
  rowProperty: { propertyName: 'city', numericMode: 'DEFAULT' },
  columnProperty: { propertyName: 'gender', numericMode: 'DISCRETE', dateGranularity: 'NONE' },
  crossAxisTopN: 10,
}
const behaviorDimBase: IPortraitBehaviorDimensionBase = {
  ...dimBase, kind: 'BEHAVIOR', eventName: 'purchase', filters: [filter], timeRange: ['2026-12-01', '2026-12-21'],
}
const behaviorMetricDim: IPortraitBehaviorDimension = {
  ...behaviorDimBase, behaviorMode: 'BEHAVIOR_METRIC', metric: 'SUM', metricPropertyName: 'amount', numericMode: 'DEFAULT',
}
const behaviorPropDim: IPortraitBehaviorDimension = {
  ...behaviorDimBase,
  behaviorMode: 'EVENT_PROPERTY',
  propertyName: 'sku',
  propertyType: MetaPropertyType.STRING,
  valueMode: 'REACH',
}
const dimConfig: PortraitDimensionConfig[] = [propDim, crossDim, behaviorMetricDim, behaviorPropDim]
void [dimBase, dimConfig]

const queryReq: IPortraitQueryReq = {
  appId: 'app-1',
  target: ruleSource,
  comparisons: [segmentSource],
  dimensions: dimConfig,
  sampleRate: 0.1,
  profileAsOf: '2026-12-21',
  enableTgi: true,
  tgiBaseline: { type: 'ALL' },
}
const bucket: IPortraitBucketDef = { key: 'b1', label: 'B1', kind: 'VALUE', sortOrder: 0, range: { min: null, max: 1 } }
const metricValue: IPortraitMetricValue = { count: 10, ratio: 0.5, crowdRatio: 0.2, tgi: 250 }
const series: IPortraitCrowdSeries = {
  crowdId: 'target', name: '目标人群', role: 'TARGET', totalUsers: 100, sampledUsers: 50, denominator: 50,
  triggeredUsers: 25, lowSample: false, values: { b1: metricValue }, cellValues: { r1c1: metricValue },
}
const dimResult: IPortraitDimensionResult = {
  dimensionId: 'd0', kind: 'PROPERTY', title: '城市', buckets: [bucket],
  rowBuckets: [bucket], columnBuckets: [bucket], series: [series],
  baselineSummary: { denominator: 100, lowSample: false, values: { b1: metricValue } },
  ratioBaseLabel: '目标人群', ratiosMayExceedTotal: false, bucketsTruncated: false, profileAsOf: '2026-12-21',
}
const crowdSummary: IPortraitCrowdSummary = {
  crowdId: 'target', name: '目标人群', role: 'TARGET', source: ruleSource, totalUsers: 100, sampledUsers: 50, warning: 'w',
}
const queryRes: IPortraitQueryRes = {
  queryId: 'q1', updateTime: '2026-12-22T00:00:00.000Z', appId: 'app-1', dataEndDate: '2026-12-21',
  sampleRate: 0.1, tgiEnabled: true, crowdSummaries: [crowdSummary], results: [dimResult],
}
const feature: IPortraitFeature = {
  featureKey: 'f1', dimensionId: 'd0', dimensionKind: 'CROSS', title: '城市', bucketLabel: '北京',
  ratio: 0.5, baselineRatio: 0.2, tgi: 250, count: 10, conditions: [behaviorCondition], profileAsOf: '2026-12-21',
}
void [queryReq, feature, bucketKind]

const appItem: IUserPortraitAppItem = { appId: 'app-1', webSites: ['example.com'] }
const estReq: IAudienceEstimateReq = { appId: 'app-1', source: segmentSource, sampleRate: 1, profileAsOf: '2026-12-21' }
const estRes: IAudienceEstimateRes = { totalUsers: 100, sampledUsers: 10, sampleRate: 0.1 }
const usersReq: IAudienceUsersReq = { appId: 'app-1', source: segmentSource, sampleRate: 0.5, profileAsOf: '2026-12-21', page: 1, pageSize: 20 }
const userItem: IPortraitAudienceUser = { userId: 'u1', appId: 'app-1', webSite: 'example.com', updatedAt: '2026-12-21', properties: { a: 1 } }
const usersRes: IAudienceUsersRes = { total: 1, page: 1, pageSize: 20, users: [userItem] }
const downloadReq: IPortraitDownloadReq = { reportId: 'r1', request: queryReq }
const downloadReq2: IPortraitDownloadReq = {}
void [appItem, estReq, estRes, usersReq, usersRes, downloadReq, downloadReq2]

const segmentItem: IPortraitSegmentItem = {
  segmentId: 'seg-1', name: '高价值用户', description: null, appId: null, rule: audienceRule, scope: 'PERSONAL',
  status: 'CALCULATING', totalUsers: 0, snapshotId: null, dataEndDate: null, calculatedAt: null, lastError: null,
  creatorId: 1, creatorName: 'admin', createTime: '2026-12-22', updateTime: '2026-12-22',
}
const segListReq: IPortraitSegmentListReq = { keyword: 'k', scope: 'ALL', appId: 'app-1', page: 1, pageSize: 10 }
const segListRes: IPortraitSegmentListRes = { list: [segmentItem], total: 1, page: 1, pageSize: 10 }
const segDetailReq: IPortraitSegmentDetailReq = { segmentId: 'seg-1' }
const segCreateReq: IPortraitSegmentCreateReq = { name: 'n', description: 'd', scope: 'PUBLIC', rule: audienceRule }
const segUpdateReq: IPortraitSegmentUpdateReq = { segmentId: 'seg-1', name: 'n2', description: 'd2', scope: 'PERSONAL', rule: audienceRule }
const segRefreshReq: IPortraitSegmentRefreshReq = { segmentId: 'seg-1', profileAsOf: '2026-12-21' }
const segDeleteReq: IPortraitSegmentDeleteReq = { segmentId: 'seg-1' }
void [segListReq, segListRes, segDetailReq, segCreateReq, segUpdateReq, segRefreshReq, segDeleteReq]

const templateConfig: IPortraitTemplateConfig = {
  dimensions: dimConfig, enableTgi: true, tgiBaseline: baseline, sampleRate: 0.2, profileAsOf: '2026-12-21',
}
const templateItem: IPortraitTemplateItem = {
  templateId: 'tpl-1', name: '模版', description: null, scope: 'PUBLIC', creatorId: 1, creatorName: 'admin',
  createTime: '2026-12-22', updateTime: '2026-12-22',
}
const templateDetail: IPortraitTemplateDetail = { ...templateItem, config: templateConfig }
const tplListReq: IPortraitTemplateListReq = { keyword: 'k', scope: 'PERSONAL', page: 1, pageSize: 10 }
const tplListRes: IPortraitTemplateListRes = { list: [templateItem], total: 1, page: 1, pageSize: 10 }
const tplDetailReq: IPortraitTemplateDetailReq = { templateId: 'tpl-1' }
const tplCreateReq: IPortraitTemplateCreateReq = { name: 'n', description: 'd', scope: 'PUBLIC', config: templateConfig }
const tplUpdateReq: IPortraitTemplateUpdateReq = { templateId: 'tpl-1', name: 'n2', config: templateConfig }
const tplDeleteReq: IPortraitTemplateDeleteReq = { templateId: 'tpl-1' }
void [templateDetail, tplListReq, tplListRes, tplDetailReq, tplCreateReq, tplUpdateReq, tplDeleteReq]

const reportItem: IPortraitReportItem = {
  reportId: 'rep-1', name: '报告', description: null, scope: 'PERSONAL', creatorId: 1, creatorName: 'admin',
  dataAsOf: '2026-12-21', createTime: '2026-12-22', updateTime: '2026-12-22',
}
const reportDetail: IPortraitReportDetail = { ...reportItem, request: queryReq, result: queryRes, crowdSnapshot: { a: 1 } }
const repListReq: IPortraitReportListReq = { keyword: 'k', scope: 'ALL', page: 1, pageSize: 10 }
const repListRes: IPortraitReportListRes = { list: [reportItem], total: 1, page: 1, pageSize: 10 }
const repDetailReq: IPortraitReportDetailReq = { reportId: 'rep-1' }
const repSaveReq: IPortraitReportSaveReq = { name: 'n', scope: 'PUBLIC', request: queryReq, result: queryRes, crowdSnapshot: {} }
const repUpdateReq: IPortraitReportUpdateReq = { reportId: 'rep-1', name: 'n2', request: queryReq, result: queryRes }
const repRecalcReq: IPortraitReportRecalculateReq = { reportId: 'rep-1' }
const repDeleteReq: IPortraitReportDeleteReq = { reportId: 'rep-1' }
void [reportDetail, repListReq, repListRes, repDetailReq, repSaveReq, repUpdateReq, repRecalcReq, repDeleteReq]

// @ts-expect-error PortraitScope 不允许其它字面量
const badScope: PortraitScope = 'TEAM'
// @ts-expect-error 行为条件 aggregator 必须是 BehaviorAggregator 枚举
const badAgg: IPortraitBehaviorCondition = { ...behaviorCondition, aggregator: 'SUM' }
// @ts-expect-error 维度缺少 display 必填字段
const badDim: IPortraitPropertyDimension = { kind: 'PROPERTY', id: 'x', propertyName: 'p', propertyType: MetaPropertyType.STRING, numericMode: 'DEFAULT' }
// @ts-expect-error EVENT_PROPERTY 分支 valueMode 不允许非法值
const badBehaviorDim: IPortraitBehaviorDimension = { ...behaviorPropDim, valueMode: 'SUM' }
// @ts-expect-error 交叉维度 kind 判别字段错误
const badCrossKind: PortraitDimensionConfig = { ...crossDim, kind: 'PROPERTY' }
void [badScope, badAgg, badDim, badBehaviorDim, badCrossKind]
`
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
