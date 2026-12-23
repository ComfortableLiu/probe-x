const assert = require('node:assert/strict')
require('ts-node').register({
  transpileOnly: true,
  skipProject: true,
  compilerOptions: { target: 'ES2022', module: 'CommonJS', moduleResolution: 'node', esModuleInterop: true },
})

const utils = require('../apps/frontend/src/pages/user-analysis/portrait/utils.ts')
const constants = require('../apps/frontend/src/pages/user-analysis/portrait/constants.ts')

const {
  getYesterdayDateStr,
  addCalendarDays,
  isValidDateOnly,
  formatPercent,
  formatTgi,
  computeTgiValue,
  canViewPortraitAnalysis,
  canExportPortraitData,
  stableStringify,
  hashString,
  hashAudienceDraft,
  createDefaultDisplay,
  createEmptyRule,
  createInitialAudienceDraft,
  createComparisonAudienceDraft,
  createInitialPortraitDraft,
  isAudienceDraftReady,
  normalizeAudienceRule,
  buildAudienceSource,
  buildPortraitQuery,
  validatePortraitDraft,
  selectCardViewModel,
  buildPortraitChartOption,
  buildCrossHeatmapOption,
  canAddFeatureForBucket,
  featureFromBucket,
  buildFeatureCombinationRule,
  getSignificantFeatures,
  computeScatterQuadrantLines,
  moveDimensionInList,
  upsertFeatureList,
  mergeTemplateDimensions,
  requestToDraft,
  parseStoredPortraitDraft,
  parseIncomingAudience,
  buildCrossCellMapKey,
} = utils

let passed = 0
function runCase(name, fn) {
  try {
    fn()
    passed += 1
    console.log(`ok ${passed} - ${name}`)
  } catch (error) {
    console.error(`not ok - ${name}`)
    throw error
  }
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

const FIXED_NOW = new Date('2026-12-22T04:00:00Z') // 东八区 2026-12-22 12:00，昨天为 2026-12-21

const userProperties = [
  { propertyName: 'age', propertyType: 'number' },
  { propertyName: 'score', propertyType: 'float' },
  { propertyName: 'is_vip', propertyType: 'boolean' },
  { propertyName: 'city', propertyType: 'string' },
  { propertyName: 'reg_date', propertyType: 'date' },
  { propertyName: 'conflict_prop', propertyType: 'string', typeConflict: true },
  ...Array.from({ length: 20 }, (_, i) => ({ propertyName: `prop_${i}`, propertyType: 'string' })),
]

const eventProperties = [
  { propertyName: 'amount', propertyType: 'float' },
  { propertyName: 'count_val', propertyType: 'number' },
  { propertyName: 'os', propertyType: 'string' },
]

function makeDisplay(overrides = {}) {
  return {
    chartType: 'COLUMN',
    viewMode: 'INDEPENDENT',
    sortRule: 'DEFAULT',
    topN: 20,
    showTgi: true,
    ...overrides,
  }
}

function makePropertyDim(id, propertyName, propertyType = 'string', extra = {}) {
  return {
    id,
    kind: 'PROPERTY',
    propertyName,
    propertyType,
    numericMode: 'DISCRETE',
    ...extra,
    display: makeDisplay(extra.display || {}),
  }
}

function makeCrossDim(id, rowName = 'city', colName = 'is_vip', extra = {}) {
  return {
    id,
    kind: 'CROSS',
    rowProperty: { propertyName: rowName, numericMode: 'DISCRETE' },
    columnProperty: { propertyName: colName, numericMode: 'DISCRETE' },
    ...extra,
    display: makeDisplay({ chartType: 'HEATMAP', ...(extra.display || {}) }),
  }
}

function makeBehaviorDim(id, eventName = 'purchase', endDate = '2026-12-21', extra = {}) {
  return {
    id,
    kind: 'BEHAVIOR',
    eventName,
    behaviorMode: 'BEHAVIOR_METRIC',
    metric: 'COUNT',
    numericMode: 'DISCRETE',
    timeRange: ['2026-12-15', endDate],
    ...extra,
    display: makeDisplay(extra.display || {}),
  }
}

function makeValidRule(propertyName = 'age', propertyType = 'number', compareType = 'GREATER_THAN', propertyValue = 18) {
  return {
    conditionGroups: [{
      logic: 'AND',
      conditions: [
        { type: 'PROPERTY', filter: { propertyName, propertyType, compareType, propertyValue } },
      ],
    }],
  }
}

function makeValidDraft() {
  return {
    appId: 'app_1',
    sampleRate: 1,
    enableTgi: false,
    tgiBaseline: { type: 'ALL' },
    target: {
      localId: 'target-audience',
      name: '目标人群',
      source: 'RULE',
      rule: makeValidRule(),
    },
    comparisons: [],
    dimensions: [makePropertyDim('dim_city', 'city', 'string')],
  }
}

runCase('constants 导出值精确匹配', () => {
  assert.equal(constants.PORTRAIT_DRAFT_STORAGE_KEY, 'user-portrait-draft:v1')
  assert.equal(constants.PORTRAIT_INCOMING_AUDIENCE_KEY, 'portrait:incoming-audience')
  assert.equal(constants.PORTRAIT_ROUTE_PATH, '/user-analysis/portrait')
  assert.equal(constants.PORTRAIT_GUIDE_PATH, '/guide/user-analysis/portrait')
  assert.deepEqual(constants.AGGREGATOR_COMPARE_TEXT, {
    GT: '大于',
    GTE: '大于等于',
    LT: '小于',
    LTE: '小于等于',
    EQ: '等于',
  })
  assert.deepEqual(constants.CHART_TYPE_OPTIONS, [
    { value: 'COLUMN', label: '柱状图' },
    { value: 'BAR', label: '条形图' },
    { value: 'TABLE', label: '表格' },
    { value: 'HEATMAP', label: '热力图' },
    { value: 'DONUT', label: '环形图' },
    { value: 'PIE', label: '饼图' },
  ])
  assert.deepEqual(constants.SORT_RULE_OPTIONS, [
    { value: 'DEFAULT', label: '默认顺序' },
    { value: 'RATIO_DESC', label: '占比从高到低' },
    { value: 'RATIO_ASC', label: '占比从低到高' },
    { value: 'TGI_DESC', label: 'TGI从高到低' },
    { value: 'TGI_ASC', label: 'TGI从低到高' },
    { value: 'COUNT_DESC', label: '人数从高到低' },
    { value: 'LABEL_ASC', label: '名称排序' },
  ])
})

runCase('1. 日期/格式化/TGI 计算边界精确', () => {
  assert.equal(getYesterdayDateStr(new Date('2026-12-22T15:59:59Z')), '2026-12-21')
  assert.equal(getYesterdayDateStr(new Date('2026-12-22T16:00:00Z')), '2026-12-22')
  assert.equal(getYesterdayDateStr(new Date('2026-01-01T00:00:00Z')), '2025-12-31')
  assert.equal(addCalendarDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addCalendarDays('2024-02-28', 1), '2024-02-29')
  assert.equal(addCalendarDays('2024-03-01', -1), '2024-02-29')
  assert.equal(isValidDateOnly('2026-12-21'), true)
  assert.equal(isValidDateOnly('2024-02-29'), true)
  assert.equal(isValidDateOnly('2026-02-30'), false)
  assert.equal(isValidDateOnly('2026-2-3'), false)
  assert.equal(isValidDateOnly('2026-12-21T00:00:00'), false)
  assert.equal(isValidDateOnly(20261221), false)
  assert.equal(formatPercent(0.3), '30.00%')
  assert.equal(formatPercent(0), '0.00%')
  assert.equal(formatPercent(null), '-')
  assert.equal(formatPercent(undefined), '-')
  assert.equal(formatPercent(Number.NaN), '-')
  assert.equal(formatTgi(120), '120.00')
  assert.equal(formatTgi(62.5), '62.50')
  assert.equal(formatTgi(null), '-')
  assert.equal(formatTgi(undefined), '-')
  assert.equal(computeTgiValue(0.3, 0.2), 150)
  assert.equal(computeTgiValue(0.3, 0), null)
  assert.equal(computeTgiValue(0.3, null), null)
  assert.equal(computeTgiValue(0.5, 0.8), 62.5)
})

runCase('2. 权限纯函数角色与权限点判断', () => {
  const adminPerm = { roles: [{ id: 1, roleName: '管理员', roleKey: 'admin' }], allPermissions: [] }
  assert.equal(canViewPortraitAnalysis(adminPerm), true)
  assert.equal(canExportPortraitData(adminPerm), true)
  const superAdminPerm = { roles: [{ id: 2, roleName: '超管', roleKey: 'super_admin' }], allPermissions: [] }
  assert.equal(canViewPortraitAnalysis(superAdminPerm), true)
  assert.equal(canExportPortraitData(superAdminPerm), true)
  const viewOnly = { roles: [], allPermissions: [{ id: 3, permissionKey: 'data:analysis:view', permissionName: '查看' }] }
  assert.equal(canViewPortraitAnalysis(viewOnly), true)
  assert.equal(canExportPortraitData(viewOnly), false)
  const exportOnly = { roles: [], allPermissions: [{ id: 4, permissionKey: 'data:analysis:export', permissionName: '导出' }] }
  assert.equal(canViewPortraitAnalysis(exportOnly), false)
  assert.equal(canExportPortraitData(exportOnly), true)
  assert.equal(canViewPortraitAnalysis(undefined), false)
  assert.equal(canExportPortraitData(undefined), false)
  assert.equal(canViewPortraitAnalysis(null), false)
  assert.equal(canExportPortraitData(null), false)
  assert.equal(canViewPortraitAnalysis({ roles: [], allPermissions: [] }), false)
  assert.equal(canExportPortraitData({ roles: [], allPermissions: [] }), false)
})

runCase('哈希与稳定序列化确定性', () => {
  assert.equal(stableStringify({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}')
  assert.equal(stableStringify([{ b: 1, a: 2 }, 3, 'x']), '[{"a":2,"b":1},3,"x"]')
  assert.equal(stableStringify({ b: undefined, a: 1 }), '{"a":1}')
  const h1 = hashString('portrait-abc')
  assert.match(h1, /^[0-9a-f]{8}$/)
  assert.equal(hashString('portrait-abc'), h1)
  assert.notEqual(hashString('portrait-abd'), h1)
  const hashDraftInput = { appId: 'a', sampleRate: 1, source: { type: 'SEGMENT', segmentId: 's1' } }
  assert.equal(typeof hashAudienceDraft(hashDraftInput), 'string')
  assert.equal(hashAudienceDraft(hashDraftInput), hashAudienceDraft(hashDraftInput))
  assert.notEqual(
    hashAudienceDraft(hashDraftInput),
    hashAudienceDraft({ ...hashDraftInput, sampleRate: 0.5 }),
  )
})

runCase('3. 工厂函数与初始草稿精确字面量', () => {
  assert.deepEqual(createDefaultDisplay('PROPERTY'), {
    chartType: 'COLUMN',
    viewMode: 'INDEPENDENT',
    sortRule: 'DEFAULT',
    topN: 20,
    showTgi: true,
    metricMode: 'RATIO',
  })
  assert.deepEqual(createDefaultDisplay('CROSS'), {
    chartType: 'HEATMAP',
    viewMode: 'INDEPENDENT',
    sortRule: 'DEFAULT',
    topN: 20,
    showTgi: true,
    metricMode: 'RATIO',
  })
  assert.deepEqual(createDefaultDisplay('BEHAVIOR'), {
    chartType: 'COLUMN',
    viewMode: 'INDEPENDENT',
    sortRule: 'DEFAULT',
    topN: 20,
    showTgi: true,
    metricMode: 'RATIO',
  })
  assert.deepEqual(createEmptyRule(), {
    conditionGroups: [{ logic: 'AND', conditions: [] }],
  })
  assert.deepEqual(createInitialAudienceDraft('a1'), {
    localId: 'a1',
    name: '目标人群',
    source: 'RULE',
    rule: { conditionGroups: [{ logic: 'AND', conditions: [] }] },
  })
  assert.deepEqual(createInitialAudienceDraft('seg1', 'SEGMENT', '已有分群'), {
    localId: 'seg1',
    name: '已有分群',
    source: 'SEGMENT',
    rule: { conditionGroups: [{ logic: 'AND', conditions: [] }] },
  })
  assert.deepEqual(createComparisonAudienceDraft('c0', 0), {
    localId: 'c0',
    name: '对比人群1',
    source: 'RULE',
    rule: { conditionGroups: [{ logic: 'AND', conditions: [] }] },
  })
  assert.deepEqual(createComparisonAudienceDraft('c2', 2), {
    localId: 'c2',
    name: '对比人群3',
    source: 'RULE',
    rule: { conditionGroups: [{ logic: 'AND', conditions: [] }] },
  })
  assert.deepEqual(createInitialPortraitDraft(), {
    sampleRate: 1,
    enableTgi: false,
    tgiBaseline: { type: 'ALL' },
    target: {
      localId: 'target-audience',
      name: '目标人群',
      source: 'RULE',
      rule: { conditionGroups: [{ logic: 'AND', conditions: [] }] },
    },
    comparisons: [],
    dimensions: [],
  })
  const initial = createInitialPortraitDraft()
  assert.notEqual(initial.target.rule.conditionGroups, createInitialPortraitDraft().target.rule.conditionGroups)
  assert.match(validatePortraitDraft(initial, { userProperties, now: FIXED_NOW }) || '', /.+/)

  const ruleDraft = makeValidDraft().target
  assert.equal(isAudienceDraftReady(ruleDraft), true)
  assert.equal(isAudienceDraftReady(createInitialAudienceDraft('t')), false)
  assert.equal(isAudienceDraftReady({ localId: 's', name: 's', source: 'SEGMENT', segmentId: ' seg1 ', rule: createEmptyRule() }), true)
  assert.equal(isAudienceDraftReady({ localId: 's', name: 's', source: 'SEGMENT', segmentId: '   ', rule: createEmptyRule() }), false)
})

runCase('3. normalizeAudienceRule 清理冗余字段且不修改冻结入参', () => {
  const filter = { propertyName: 'os', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'ios' }
  const input = deepFreeze({
    appId: '  app_9 ',
    profileAsOf: '2026-12-20',
    conditionGroups: [
      {
        logic: 'OR',
        conditions: [
          {
            type: 'PROPERTY',
            filter: { propertyName: 'age', propertyType: 'number', compareType: 'EQUAL', propertyValue: 0, extra: 1 },
            bogus: true,
          },
          {
            type: 'BEHAVIOR',
            eventName: ' click ',
            aggregator: 'DID',
            compareType: 'GT',
            compareValue: 3,
            metricPropertyName: 'amount',
            filters: [],
            timeRange: ['2026-12-01', '2026-12-10'],
          },
          {
            type: 'BEHAVIOR',
            eventName: 'pay',
            aggregator: 'COUNT',
            compareType: 'GTE',
            compareValue: 2,
            metricPropertyName: 'should_drop',
            filters: [filter],
            timeRange: ['2026-12-01', '2026-12-10'],
          },
          {
            type: 'BEHAVIOR',
            eventName: 'pay',
            aggregator: 'SUM',
            compareType: 'LT',
            compareValue: 99.5,
            metricPropertyName: 'amount',
            timeRange: ['2026-12-02', '2026-12-11'],
          },
        ],
      },
      { logic: 'AND', conditions: [] },
    ],
  })
  const out = normalizeAudienceRule(input)
  assert.notEqual(out, input)
  assert.deepEqual(out, {
    appId: 'app_9',
    profileAsOf: '2026-12-20',
    conditionGroups: [
      {
        logic: 'OR',
        conditions: [
          { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'EQUAL', propertyValue: 0 } },
          { type: 'BEHAVIOR', eventName: 'click', aggregator: 'DID', timeRange: ['2026-12-01', '2026-12-10'] },
          {
            type: 'BEHAVIOR',
            eventName: 'pay',
            aggregator: 'COUNT',
            filters: [{ propertyName: 'os', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'ios' }],
            timeRange: ['2026-12-01', '2026-12-10'],
            compareType: 'GTE',
            compareValue: 2,
          },
          {
            type: 'BEHAVIOR',
            eventName: 'pay',
            aggregator: 'SUM',
            timeRange: ['2026-12-02', '2026-12-11'],
            compareType: 'LT',
            compareValue: 99.5,
            metricPropertyName: 'amount',
          },
        ],
      },
      { logic: 'AND', conditions: [] },
    ],
  })
  const blankApp = normalizeAudienceRule({ appId: '   ', conditionGroups: [] })
  assert.deepEqual(blankApp, { conditionGroups: [] })
  assert.equal('profileAsOf' in blankApp, false)

  const segSource = buildAudienceSource({ localId: 's', name: 's', source: 'SEGMENT', segmentId: ' seg_8 ', rule: createEmptyRule() })
  assert.deepEqual(segSource, { type: 'SEGMENT', segmentId: 'seg_8' })
  const ruleSource = buildAudienceSource(makeValidDraft().target)
  assert.equal(ruleSource.type, 'RULE')
  assert.deepEqual(ruleSource.rule.conditionGroups[0].conditions[0].filter.propertyValue, 18)
})

runCase('3. 0 / false / 空字符串属性筛选值校验合法', () => {
  const draft = makeValidDraft()
  draft.target.rule = deepFreeze({
    conditionGroups: [{
      logic: 'AND',
      conditions: [
        { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'EQUAL', propertyValue: 0 } },
        { type: 'PROPERTY', filter: { propertyName: 'is_vip', propertyType: 'boolean', compareType: 'EQUAL', propertyValue: 0 } },
      ],
    }],
  })
  assert.equal(validatePortraitDraft(deepFreeze(draft), { userProperties, now: FIXED_NOW }), null)
  const boolFalseDraft = makeValidDraft()
  boolFalseDraft.target.rule.conditionGroups[0].conditions = [
    { type: 'PROPERTY', filter: { propertyName: 'is_vip', propertyType: 'boolean', compareType: 'EQUAL', propertyValue: false } },
  ]
  assert.equal(validatePortraitDraft(boolFalseDraft, { userProperties, now: FIXED_NOW }), null)
  const strZeroDraft = makeValidDraft()
  strZeroDraft.target.rule.conditionGroups[0].conditions = [
    { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'EQUAL', propertyValue: '0' } },
  ]
  assert.equal(validatePortraitDraft(strZeroDraft, { userProperties, now: FIXED_NOW }), null)

  const badBool = makeValidDraft()
  badBool.target.rule.conditionGroups[0].conditions = [
    { type: 'PROPERTY', filter: { propertyName: 'is_vip', propertyType: 'boolean', compareType: 'EQUAL', propertyValue: 'yes' } },
  ]
  assert.notEqual(validatePortraitDraft(badBool, { userProperties, now: FIXED_NOW }), null)

  const badNum = makeValidDraft()
  badNum.target.rule.conditionGroups[0].conditions = [
    { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'EQUAL', propertyValue: true } },
  ]
  assert.notEqual(validatePortraitDraft(badNum, { userProperties, now: FIXED_NOW }), null)

  const badRange = makeValidDraft()
  badRange.target.rule.conditionGroups[0].conditions = [
    { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'RANGE', propertyValue: [10] } },
  ]
  assert.notEqual(validatePortraitDraft(badRange, { userProperties, now: FIXED_NOW }), null)

  const badRegex = makeValidDraft()
  badRegex.target.rule.conditionGroups[0].conditions = [
    { type: 'PROPERTY', filter: { propertyName: 'city', propertyType: 'string', compareType: 'REGEX', propertyValue: '[' } },
  ]
  assert.notEqual(validatePortraitDraft(badRegex, { userProperties, now: FIXED_NOW }), null)
  const nonStrRegex = makeValidDraft()
  nonStrRegex.target.rule.conditionGroups[0].conditions = [
    { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'REGEX', propertyValue: '1.*' } },
  ]
  assert.notEqual(validatePortraitDraft(nonStrRegex, { userProperties, now: FIXED_NOW }), null)
  const longRegex = makeValidDraft()
  longRegex.target.rule.conditionGroups[0].conditions = [
    { type: 'PROPERTY', filter: { propertyName: 'city', propertyType: 'string', compareType: 'REGEX', propertyValue: 'a'.repeat(201) } },
  ]
  assert.notEqual(validatePortraitDraft(longRegex, { userProperties, now: FIXED_NOW }), null)
})

runCase('4. 校验：对比人群数量、抽样比例、TGI 基准', () => {
  const five = makeValidDraft()
  five.comparisons = Array.from({ length: 5 }, (_, i) => ({
    localId: `c${i}`,
    name: `对比${i}`,
    source: 'SEGMENT',
    segmentId: `seg_${i}`,
    rule: createEmptyRule(),
  }))
  assert.equal(validatePortraitDraft(five, { userProperties, now: FIXED_NOW }), null)
  const six = { ...five, comparisons: [...five.comparisons, { localId: 'c5', name: 'c5', source: 'SEGMENT', segmentId: 's5', rule: createEmptyRule() }] }
  assert.match(validatePortraitDraft(six, { userProperties, now: FIXED_NOW }) || '', /5/)

  const badRate = { ...five, sampleRate: 0 }
  assert.match(validatePortraitDraft(badRate, { userProperties, now: FIXED_NOW }) || '', /抽样/)
  assert.match(validatePortraitDraft({ ...five, sampleRate: 1.2 }, { userProperties, now: FIXED_NOW }) || '', /抽样/)
  assert.match(validatePortraitDraft({ ...five, profileAsOf: '2026-02-30' }, { userProperties, now: FIXED_NOW }) || '', /日期|快照/)

  const badTgi = { ...five, enableTgi: true, tgiBaseline: { type: 'SEGMENT', segmentId: '' } }
  assert.notEqual(validatePortraitDraft(badTgi, { userProperties, now: FIXED_NOW }), null)
  const goodTgi = {
    ...five,
    enableTgi: true,
    tgiBaseline: { type: 'RULE', rule: makeValidRule('city', 'string', 'EQUAL', '上海') },
  }
  assert.equal(validatePortraitDraft(goodTgi, { userProperties, now: FIXED_NOW }), null)
})

runCase('4. 校验：PROPERTY 维度数量/重复/user_id/类型冲突/自定义分桶', () => {
  const twelveProps = ['age', 'score', 'is_vip', 'city', 'reg_date', ...Array.from({ length: 7 }, (_, i) => `prop_${i}`)]
    .map((name, i) => makePropertyDim(`p${i}`, name, userProperties.find(p => p.propertyName === name).propertyType))
  const base = makeValidDraft()
  assert.equal(validatePortraitDraft({ ...base, dimensions: twelveProps }, { userProperties, now: FIXED_NOW }), null)
  const thirteen = [...twelveProps, makePropertyDim('p12', 'prop_7', 'string')]
  assert.match(validatePortraitDraft({ ...base, dimensions: thirteen }, { userProperties, now: FIXED_NOW }) || '', /12/)

  assert.match(validatePortraitDraft({ ...base, dimensions: [] }, { userProperties, now: FIXED_NOW }) || '', /1|画像/)
  assert.notEqual(validatePortraitDraft({
    ...base,
    dimensions: [makePropertyDim('a', 'city'), makePropertyDim('b', 'city')],
  }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({
    ...base,
    dimensions: [makePropertyDim('a', 'city'), makePropertyDim('a', 'age', 'number')],
  }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({
    ...base,
    dimensions: [makePropertyDim('uid', 'user_id', 'string')],
  }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({
    ...base,
    dimensions: [makePropertyDim('conf', 'conflict_prop', 'string')],
  }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({
    ...base,
    dimensions: [makePropertyDim('missing', 'not_exist', 'string')],
  }, { userProperties, now: FIXED_NOW }), null)

  const customAge = (buckets) => makePropertyDim('ca', 'age', 'number', { numericMode: 'CUSTOM', numericBuckets: buckets })
  assert.notEqual(validatePortraitDraft({ ...base, dimensions: [customAge([{ min: 0, max: 10 }, { min: 5, max: 20 }])] }, { userProperties, now: FIXED_NOW }), null)
  assert.match(validatePortraitDraft({ ...base, dimensions: [customAge([{ min: 0, max: 10 }, { min: 5, max: 20 }])] }, { userProperties, now: FIXED_NOW }) || '', /重叠/)
  assert.notEqual(validatePortraitDraft({ ...base, dimensions: [customAge([{ min: 10, max: 10 }])] }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({ ...base, dimensions: [customAge([{ min: 20, max: 10 }])] }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({ ...base, dimensions: [customAge([{ min: null, max: null }])] }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({ ...base, dimensions: [customAge([{ min: '0', max: 10 }])] }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({
    ...base,
    dimensions: [customAge(Array.from({ length: 21 }, (_, i) => ({ min: i * 10, max: (i + 1) * 10 })))],
  }, { userProperties, now: FIXED_NOW }), null)
  assert.equal(validatePortraitDraft({
    ...base,
    dimensions: [customAge([{ min: 0, max: 10 }, { min: 10, max: 20 }])],
  }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({
    ...base,
    dimensions: [makePropertyDim('cstr', 'city', 'string', { numericMode: 'CUSTOM', numericBuckets: [{ min: 0, max: 10 }] })],
  }, { userProperties, now: FIXED_NOW }), null)
})

runCase('4. 校验：CROSS 与 BEHAVIOR 失败分支', () => {
  const base = makeValidDraft()
  const twoCross = [makeCrossDim('x1', 'city', 'is_vip'), makeCrossDim('x2', 'age', 'reg_date')]
  assert.match(validatePortraitDraft({ ...base, dimensions: twoCross }, { userProperties, now: FIXED_NOW }) || '', /1/)
  assert.equal(validatePortraitDraft({ ...base, dimensions: [makeCrossDim('x1')] }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({
    ...base,
    dimensions: [makeCrossDim('x1', 'city', 'city')],
  }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({
    ...base,
    dimensions: [makeCrossDim('x1', 'user_id', 'city')],
  }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({
    ...base,
    dimensions: [makeCrossDim('x1', 'city', 'age', { crossAxisTopN: 0 })],
  }, { userProperties, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft({
    ...base,
    dimensions: [makeCrossDim('x1', 'city', 'age', { crossAxisTopN: 51 })],
  }, { userProperties, now: FIXED_NOW }), null)
  assert.equal(validatePortraitDraft({
    ...base,
    dimensions: [makeCrossDim('x1', 'city', 'age', { crossAxisTopN: 50 })],
  }, { userProperties, now: FIXED_NOW }), null)

  const sixBehavior = Array.from({ length: 6 }, (_, i) => makeBehaviorDim(`b${i}`))
  assert.equal(validatePortraitDraft({ ...base, dimensions: sixBehavior }, { userProperties, now: FIXED_NOW }), null)
  assert.match(validatePortraitDraft({
    ...base,
    dimensions: [...sixBehavior, makeBehaviorDim('b6')],
  }, { userProperties, now: FIXED_NOW }) || '', /6/)
  assert.match(validatePortraitDraft({
    ...base,
    dimensions: [makeBehaviorDim('bt', 'purchase', '2026-12-22')],
  }, { userProperties, now: FIXED_NOW }) || '', /昨日|T\+1/)
  assert.equal(validatePortraitDraft({
    ...base,
    dimensions: [makeBehaviorDim('bt', 'purchase', '2026-12-21')],
  }, { userProperties, now: FIXED_NOW }), null)

  const sumString = makeBehaviorDim('bs', 'purchase', '2026-12-21', {
    metric: 'SUM',
    metricPropertyName: 'os',
  })
  assert.match(validatePortraitDraft({ ...base, dimensions: [sumString] }, { userProperties, eventProperties, now: FIXED_NOW }) || '', /数值|SUM/)
  const sumGood = makeBehaviorDim('bs2', 'purchase', '2026-12-21', {
    metric: 'SUM',
    metricPropertyName: 'amount',
  })
  assert.equal(validatePortraitDraft({ ...base, dimensions: [sumGood] }, { userProperties, eventProperties, now: FIXED_NOW }), null)
  const sumBadCustom = makeBehaviorDim('bs3', 'purchase', '2026-12-21', {
    metric: 'SUM',
    metricPropertyName: 'amount',
    numericMode: 'CUSTOM',
    numericBuckets: [{ min: 5, max: 2 }],
  })
  assert.notEqual(validatePortraitDraft({ ...base, dimensions: [sumBadCustom] }, { userProperties, eventProperties, now: FIXED_NOW }), null)

  const firstPropMissing = makeBehaviorDim('ep1', 'purchase', '2026-12-21', {
    behaviorMode: 'EVENT_PROPERTY',
    propertyName: 'not_exist_prop',
    valueMode: 'FIRST',
  })
  assert.notEqual(validatePortraitDraft({ ...base, dimensions: [firstPropMissing] }, { userProperties, eventProperties, now: FIXED_NOW }), null)
  const firstPropBadMode = makeBehaviorDim('ep2', 'purchase', '2026-12-21', {
    behaviorMode: 'EVENT_PROPERTY',
    propertyName: 'os',
    valueMode: 'BAD',
  })
  assert.notEqual(validatePortraitDraft({ ...base, dimensions: [firstPropBadMode] }, { userProperties, eventProperties, now: FIXED_NOW }), null)
  const firstPropOk = makeBehaviorDim('ep3', 'purchase', '2026-12-21', {
    behaviorMode: 'EVENT_PROPERTY',
    propertyName: 'os',
    valueMode: 'REACH',
    filters: [{ propertyName: 'amount', propertyType: 'float', compareType: 'GREATER_THAN', propertyValue: 0 }],
  })
  assert.equal(validatePortraitDraft({ ...base, dimensions: [firstPropOk] }, { userProperties, eventProperties, now: FIXED_NOW }), null)
})

runCase('buildPortraitQuery 规范化维度/display/tgiBaseline 且不修改冻结草稿', () => {
  const draft = makeValidDraft()
  draft.appId = '  app_42  '
  draft.profileAsOf = '2026-12-21'
  draft.sampleRate = 0.5
  draft.enableTgi = true
  draft.tgiBaseline = {
    type: 'RULE',
    rule: {
      appId: '  app_42 ',
      conditionGroups: [{
        logic: 'AND',
        conditions: [{
          type: 'BEHAVIOR',
          eventName: ' pv ',
          aggregator: 'DID',
          compareType: 'GT',
          compareValue: 9,
          filters: [],
          timeRange: ['2026-12-01', '2026-12-21'],
        }],
      }],
    },
  }
  draft.target.rule.appId = '  rule_app  '
  draft.comparisons = [{
    localId: 'c1',
    name: '对比人群1',
    source: 'SEGMENT',
    segmentId: 'seg_1',
    rule: createEmptyRule(),
  }]
  draft.dimensions = [
    makePropertyDim('d1', 'city', 'string', { numericMode: 'CUSTOM', numericBuckets: [{ min: 0, max: 10 }], topN: 0, display: { topN: 0, chartType: 'BAR' }, profileAsOf: undefined }),
    makePropertyDim('d2', 'age', 'number', { numericMode: 'CUSTOM', numericBuckets: [{ min: 0, max: 30 }], display: { topN: 150 } }),
    makePropertyDim('d3', 'reg_date', 'date', { display: { topN: 7.8 } }),
  ]
  const frozen = deepFreeze(draft)
  const q = buildPortraitQuery(frozen)
  assert.equal(q.appId, 'app_42')
  assert.equal(q.profileAsOf, '2026-12-21')
  assert.equal(q.sampleRate, 0.5)
  assert.equal(q.enableTgi, true)
  assert.deepEqual(q.target, {
    type: 'RULE',
    rule: {
      appId: 'rule_app',
      conditionGroups: [{
        logic: 'AND',
        conditions: [{ type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'GREATER_THAN', propertyValue: 18 } }],
      }],
    },
  })
  assert.deepEqual(q.comparisons, [{ type: 'SEGMENT', segmentId: 'seg_1' }])
  assert.deepEqual(q.tgiBaseline, {
    type: 'RULE',
    rule: {
      appId: 'app_42',
      conditionGroups: [{
        logic: 'AND',
        conditions: [{ type: 'BEHAVIOR', eventName: 'pv', aggregator: 'DID', timeRange: ['2026-12-01', '2026-12-21'] }],
      }],
    },
  })
  const d0 = q.dimensions[0]
  assert.equal(d0.numericMode, 'DISCRETE')
  assert.equal('numericBuckets' in d0, false)
  assert.equal('profileAsOf' in d0, false)
  assert.deepEqual(d0.display, {
    chartType: 'BAR',
    viewMode: 'INDEPENDENT',
    sortRule: 'DEFAULT',
    topN: 20,
    showTgi: true,
    metricMode: 'RATIO',
  })
  const d1 = q.dimensions[1]
  assert.equal(d1.numericMode, 'CUSTOM')
  assert.deepEqual(d1.numericBuckets, [{ min: 0, max: 30 }])
  assert.equal(d1.display.topN, 100)
  const d2 = q.dimensions[2]
  assert.equal(d2.dateGranularity, 'NONE')
  assert.equal(d2.display.topN, 7)

  d1.numericBuckets[0].min = 999
  d1.display.topN = 3
  assert.equal(frozen.dimensions[1].numericBuckets[0].min, 0)
  assert.equal(frozen.dimensions[1].display.topN, 150)

  const noTgiQ = buildPortraitQuery(makeValidDraft())
  assert.equal(noTgiQ.enableTgi, false)
  assert.equal('tgiBaseline' in noTgiQ, false)
  assert.equal('profileAsOf' in noTgiQ, false)
})

function makeOneDimResult() {
  return {
    dimensionId: 'dim_abc',
    kind: 'PROPERTY',
    title: 'ABC 分布',
    buckets: [
      { key: 's_a', label: 'A', kind: 'VALUE', sortOrder: 0 },
      { key: 's_b', label: 'B', kind: 'VALUE', sortOrder: 1 },
      { key: 's_c', label: 'C', kind: 'VALUE', sortOrder: 2 },
    ],
    series: [
      {
        crowdId: 'target',
        name: '目标',
        role: 'TARGET',
        totalUsers: 200,
        sampledUsers: 100,
        denominator: 100,
        values: {
          s_a: { count: 20, ratio: 0.2, tgi: 200 },
          s_b: { count: 10, ratio: 0.1, tgi: 50 },
          s_c: { count: 30, ratio: 0.3, tgi: 150 },
        },
      },
      {
        crowdId: 'comparison_0',
        name: '对比1',
        role: 'COMPARISON',
        totalUsers: 100,
        sampledUsers: 50,
        denominator: 50,
        values: {
          s_a: { count: 10, ratio: 0.2, tgi: 100 },
          s_c: { count: 15, ratio: 0.3, tgi: 150 },
        },
      },
    ],
    baselineSummary: {
      denominator: 200,
      values: {
        s_a: { count: 20, ratio: 0.1, tgi: 100 },
        s_b: { count: 40, ratio: 0.2, tgi: 100 },
        s_c: { count: 20, ratio: 0.1, tgi: 100 },
      },
    },
    ratioBaseLabel: '人群总数',
    ratiosMayExceedTotal: false,
    bucketsTruncated: false,
  }
}

runCase('5. selectCardViewModel TopN 排序与残差手算（场景1）', () => {
  const result = deepFreeze(makeOneDimResult())
  const vm = selectCardViewModel(result, makeDisplay({ topN: 2, sortRule: 'RATIO_DESC' }))
  assert.equal(vm.dimensionId, 'dim_abc')
  assert.equal(vm.kind, 'PROPERTY')
  assert.equal(vm.title, 'ABC 分布')
  assert.equal(vm.effectiveChartType, 'COLUMN')
  assert.equal(vm.fallbackApplied, false)
  assert.equal(vm.viewMode, 'INDEPENDENT')
  assert.equal(vm.ratioBaseLabel, '人群总数')
  assert.equal(vm.ratiosMayExceedTotal, false)
  assert.deepEqual(vm.crowds, [
    { crowdId: 'target', name: '目标', role: 'TARGET' },
    { crowdId: 'comparison_0', name: '对比1', role: 'COMPARISON' },
  ])
  assert.equal(vm.rows.length, 3)
  assert.deepEqual(vm.rows.map(r => r.bucket.key), ['s_c', 's_a', '__topn_other__'])
  assert.deepEqual(vm.buckets.map(b => b.key), ['s_c', 's_a', '__topn_other__'])
  assert.equal(vm.rows[0].isSyntheticOther, false)
  assert.equal(vm.rows[2].isSyntheticOther, true)
  assert.deepEqual(vm.rows[2].bucket, { key: '__topn_other__', label: '其余分组', kind: 'OTHER', sortOrder: 999999 })
  assert.deepEqual(vm.rows[2].metrics.target, { count: 50, ratio: 0.5, tgi: 62.5 })
  assert.deepEqual(vm.rows[2].baselineMetric, { count: 160, ratio: 0.8 })
  assert.deepEqual(vm.rows[2].metrics['comparison_0'], { count: 25, ratio: 0.5, tgi: 62.5 })
  assert.deepEqual(vm.rows[0].metrics['comparison_0'], { count: 15, ratio: 0.3, tgi: 150 })
  assert.deepEqual(vm.rows[1].metrics['comparison_0'], { count: 10, ratio: 0.2, tgi: 100 })
  const ratioSum = vm.rows.reduce((sum, r) => sum + r.metrics.target.ratio, 0)
  assert.ok(Math.abs(ratioSum - 1) < 1e-12, `ratio sum should be 1, got ${ratioSum}`)

  const allReal = selectCardViewModel(result, makeDisplay({ topN: 3, sortRule: 'RATIO_DESC' }))
  const rowB = allReal.rows.find(r => r.bucket.key === 's_b')
  assert.ok(rowB)
  assert.deepEqual(rowB.metrics['comparison_0'], { count: 0, ratio: 0, tgi: null })
  assert.deepEqual(allReal.rows[3].metrics.target, { count: 40, ratio: 0.4, tgi: 66.67 })
  assert.deepEqual(allReal.rows[3].baselineMetric, { count: 120, ratio: 0.6 })
  assert.deepEqual(allReal.rows[3].metrics['comparison_0'], { count: 25, ratio: 0.5, tgi: 83.33 })

  const noBaselineResult = makeOneDimResult()
  delete noBaselineResult.baselineSummary
  const vmNoBase = selectCardViewModel(noBaselineResult, makeDisplay({ topN: 1 }))
  assert.equal('baselineMetric' in vmNoBase.rows[0], false)
  assert.equal('baselineMetric' in vmNoBase.rows[1], false)
  assert.deepEqual(vmNoBase.rows[1].metrics.target, { count: 80, ratio: 0.8, tgi: null })
  assert.equal('crossMatrix' in vm, false)

  const labelSorted = selectCardViewModel(result, makeDisplay({ sortRule: 'LABEL_ASC', topN: 3 }))
  assert.deepEqual(labelSorted.rows.map(r => r.bucket.key), ['s_a', 's_b', 's_c', '__topn_other__'])
  const countSorted = selectCardViewModel(result, makeDisplay({ sortRule: 'COUNT_DESC', topN: 3 }))
  assert.deepEqual(countSorted.rows.map(r => r.bucket.key), ['s_c', 's_a', 's_b', '__topn_other__'])
  const ratioAsc = selectCardViewModel(result, makeDisplay({ sortRule: 'RATIO_ASC', topN: 3 }))
  assert.deepEqual(ratioAsc.rows.map(r => r.bucket.key), ['s_b', 's_a', 's_c', '__topn_other__'])
  const tgiDesc = selectCardViewModel(result, makeDisplay({ sortRule: 'TGI_DESC', topN: 3 }))
  assert.deepEqual(tgiDesc.rows.map(r => r.bucket.key), ['s_a', 's_c', 's_b', '__topn_other__'])
})

runCase('5. selectCardViewModel TGI null 恒排最后（场景2）', () => {
  const result = makeOneDimResult()
  result.buckets.push({ key: 's_null', label: 'N', kind: 'VALUE', sortOrder: 3 })
  result.series[0].values.s_null = { count: 5, ratio: 0.05, tgi: null }
  result.series[1].values.s_null = { count: 2, ratio: 0.04, tgi: null }
  result.baselineSummary.values.s_null = { count: 10, ratio: 0.05, tgi: 100 }

  const asc = selectCardViewModel(result, makeDisplay({ sortRule: 'TGI_ASC', topN: 10 }))
  assert.deepEqual(asc.rows.map(r => r.bucket.key), ['s_b', 's_c', 's_a', 's_null', '__topn_other__'])
  assert.equal(asc.rows[0].bucket.key, 's_b')
  const desc = selectCardViewModel(result, makeDisplay({ sortRule: 'TGI_DESC', topN: 10 }))
  assert.deepEqual(desc.rows.map(r => r.bucket.key), ['s_a', 's_c', 's_b', 's_null', '__topn_other__'])
  assert.equal(desc.rows[0].bucket.key, 's_a')
})

runCase('5. REACH 不生成残差 & MERGED 回退规则（场景3/4）', () => {
  const reach = makeOneDimResult()
  reach.ratiosMayExceedTotal = true
  reach.buckets = [
    { key: 's_a', label: 'A', kind: 'VALUE', sortOrder: 0 },
    { key: 's_b', label: 'B', kind: 'VALUE', sortOrder: 1 },
  ]
  reach.series[0].values = {
    s_a: { count: 80, ratio: 0.8, tgi: 120 },
    s_b: { count: 70, ratio: 0.7, tgi: 110 },
  }
  const reachVm = selectCardViewModel(reach, makeDisplay({ topN: 1 }))
  assert.equal(reachVm.rows.length, 1)
  assert.equal(reachVm.rows[0].isSyntheticOther, false)
  assert.equal(reachVm.ratiosMayExceedTotal, true)

  const mergedDonut = selectCardViewModel(makeOneDimResult(), makeDisplay({ viewMode: 'MERGED', chartType: 'DONUT' }))
  assert.equal(mergedDonut.effectiveChartType, 'COLUMN')
  assert.equal(mergedDonut.fallbackApplied, true)
  const mergedPie = selectCardViewModel(makeOneDimResult(), makeDisplay({ viewMode: 'MERGED', chartType: 'PIE' }))
  assert.equal(mergedPie.effectiveChartType, 'COLUMN')
  assert.equal(mergedPie.fallbackApplied, true)
  const mergedHeatmap = selectCardViewModel(makeOneDimResult(), makeDisplay({ viewMode: 'MERGED', chartType: 'HEATMAP' }))
  assert.equal(mergedHeatmap.effectiveChartType, 'COLUMN')
  assert.equal(mergedHeatmap.fallbackApplied, true)
  const mergedBar = selectCardViewModel(makeOneDimResult(), makeDisplay({ viewMode: 'MERGED', chartType: 'BAR' }))
  assert.equal(mergedBar.effectiveChartType, 'BAR')
  assert.equal(mergedBar.fallbackApplied, false)
  const indepDonut = selectCardViewModel(makeOneDimResult(), makeDisplay({ viewMode: 'INDEPENDENT', chartType: 'DONUT' }))
  assert.equal(indepDonut.effectiveChartType, 'DONUT')
  assert.equal(indepDonut.fallbackApplied, false)
})

runCase('5. CROSS crossMatrix / rows / key 规则（场景5）', () => {
  assert.equal(buildCrossCellMapKey('target', 'r1', 'c1'), 'target|r1::c1')
  const crossResult = deepFreeze({
    dimensionId: 'cross1',
    kind: 'CROSS',
    title: '城市 × 会员',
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
        name: '目标',
        role: 'TARGET',
        totalUsers: 100,
        sampledUsers: 50,
        denominator: 50,
        values: {},
        cellValues: {
          'r1::c1': { count: 10, ratio: 0.2, tgi: 120 },
        },
      },
    ],
    baselineSummary: {
      denominator: 100,
      values: {},
      cellValues: {
        'r1::c1': { count: 20, ratio: 0.2 },
        'r2::c1': { count: 15, ratio: 0.15 },
      },
    },
    ratioBaseLabel: '人群总数',
    ratiosMayExceedTotal: false,
    bucketsTruncated: false,
  })
  const vm = selectCardViewModel(crossResult, makeDisplay({ chartType: 'HEATMAP', topN: 20 }))
  assert.equal(vm.kind, 'CROSS')
  assert.ok(vm.crossMatrix)
  assert.deepEqual(vm.crossMatrix.rows.map(b => b.key), ['r1', 'r2'])
  assert.deepEqual(vm.crossMatrix.columns.map(b => b.key), ['c1', 'c2'])
  assert.deepEqual(Object.keys(vm.crossMatrix.cells).sort(), [
    'target|r1::c1',
    'target|r1::c2',
    'target|r2::c1',
    'target|r2::c2',
  ])
  assert.deepEqual(vm.crossMatrix.cells['target|r1::c2'], { count: 0, ratio: 0, tgi: null })
  assert.deepEqual(vm.crossMatrix.cells['target|r2::c1'], { count: 0, ratio: 0, tgi: null })
  assert.deepEqual(vm.crossMatrix.cells['target|r1::c1'], { count: 10, ratio: 0.2, tgi: 120 })
  assert.equal(vm.rows.length, 4)
  assert.ok(vm.rows.every(r => r.isSyntheticOther === false))
  assert.deepEqual(vm.rows.map(r => r.bucket.key), ['r1::c1', 'r1::c2', 'r2::c1', 'r2::c2'])
  assert.deepEqual(vm.rows.map(r => r.bucket.label), ['R1 × C1', 'R1 × C2', 'R2 × C1', 'R2 × C2'])
  assert.deepEqual(vm.rows[0].metrics.target, { count: 10, ratio: 0.2, tgi: 120 })
  assert.deepEqual(vm.rows[0].baselineMetric, { count: 20, ratio: 0.2 })
  assert.equal(vm.rows[1].baselineMetric, undefined)
  assert.deepEqual(vm.buckets.map(b => b.key), vm.rows.map(r => r.bucket.key))

  const twoCrowdCross = {
    ...crossResult,
    series: [
      crossResult.series[0],
      { ...crossResult.series[0], crowdId: 'comparison_0', role: 'COMPARISON' },
    ],
  }
  const vm2 = selectCardViewModel(twoCrowdCross, makeDisplay({ chartType: 'HEATMAP', topN: 2 }))
  assert.equal(Object.keys(vm2.crossMatrix.cells).length, 8)
  assert.equal(vm2.rows.length, 2)
  assert.ok(vm2.rows.every(r => r.isSyntheticOther === false))
})

runCase('6. buildPortraitChartOption COLUMN/BAR/DONUT/PIE/TABLE/TGI', () => {
  const vm = selectCardViewModel(makeOneDimResult(), makeDisplay({ viewMode: 'MERGED', chartType: 'COLUMN', topN: 2, sortRule: 'RATIO_DESC' }))
  const colOpt = buildPortraitChartOption(vm, { showTgi: false, metricMode: 'RATIO' })
  assert.equal(colOpt.series.length, 2)
  assert.equal(colOpt.series[0].type, 'bar')
  assert.equal(colOpt.series[1].type, 'bar')
  assert.deepEqual(colOpt.xAxis.data, ['C', 'A', '其余分组'])
  assert.equal(colOpt.yAxis.axisLabel.formatter(0.3), '30%')
  assert.equal(colOpt.yAxis.axisLabel.formatter(0.1234), '12.34%')
  assert.equal(colOpt.tooltip.valueFormatter(0.3), '30.00%')
  assert.deepEqual(colOpt.series[0].data, [0.3, 0.2, 0.5])
  assert.equal(colOpt.legend.show, true)

  const barOpt = buildPortraitChartOption(selectCardViewModel(makeOneDimResult(), makeDisplay({ chartType: 'BAR', topN: 2, sortRule: 'RATIO_DESC' })), { metricMode: 'RATIO', showTgi: false })
  assert.equal(barOpt.yAxis.type, 'category')
  assert.equal(barOpt.xAxis.type, 'value')
  assert.deepEqual(barOpt.yAxis.data, ['C', 'A', '其余分组'])
  assert.deepEqual(barOpt.xAxis.axisLabel.formatter(0.25), '25%')

  for (const chartType of ['DONUT', 'PIE']) {
    const pieVm = selectCardViewModel(makeOneDimResult(), makeDisplay({ viewMode: 'INDEPENDENT', chartType, topN: 3 }))
    const opt = buildPortraitChartOption(pieVm, { onlyCrowdId: 'target', metricMode: 'RATIO', showTgi: false })
    assert.equal(opt.series[0].type, 'pie')
    assert.equal(opt.series.length, 1)
    if (chartType === 'DONUT') assert.ok(Array.isArray(opt.series[0].radius))
    else {
      assert.equal(Array.isArray(opt.series[0].radius), false)
      assert.equal(opt.series[0].radius, '70%')
    }
    assert.equal('xAxis' in opt, false)
    assert.equal('yAxis' in opt, false)
    assert.deepEqual(opt.series[0].data[0], { name: 'A', value: 0.2 })
  }

  const tgiCol = buildPortraitChartOption(vm, { metricMode: 'TGI', showTgi: true })
  assert.deepEqual(tgiCol.series[0].markLine.data, [{ yAxis: 100 }])
  assert.deepEqual(tgiCol.series[0].data, [150, 200, 62.5])
  assert.equal(tgiCol.yAxis.axisLabel, undefined)
  const tgiBar = buildPortraitChartOption(selectCardViewModel(makeOneDimResult(), makeDisplay({ chartType: 'BAR', topN: 2 })), { metricMode: 'TGI', showTgi: true })
  assert.deepEqual(tgiBar.series[0].markLine.data, [{ xAxis: 100 }])
  const tgiHidden = buildPortraitChartOption(vm, { metricMode: 'TGI', showTgi: false })
  assert.equal('markLine' in tgiHidden.series[0], false)
  assert.equal(tgiHidden.yAxis.axisLabel.formatter(0.3), '30%')

  const tableOpt = buildPortraitChartOption(selectCardViewModel(makeOneDimResult(), makeDisplay({ chartType: 'TABLE' })), {})
  assert.equal(tableOpt, null)
  assert.equal(buildPortraitChartOption(vm, { onlyCrowdId: 'not_exist' }), null)
})

runCase('6. 1D HEATMAP 与 buildCrossHeatmapOption', () => {
  const vm = selectCardViewModel(makeOneDimResult(), makeDisplay({ chartType: 'HEATMAP', topN: 2, sortRule: 'DEFAULT' }))
  const hm = buildPortraitChartOption(vm, { metricMode: 'RATIO', showTgi: false })
  assert.equal(hm.series[0].type, 'heatmap')
  assert.deepEqual(hm.xAxis.data, ['A', 'B', '其余分组'])
  assert.deepEqual(hm.yAxis.data, ['目标', '对比1'])
  assert.deepEqual(hm.series[0].data[0], [0, 0, 0.2])
  assert.deepEqual(hm.series[0].data[3], [0, 1, 0.2])
  assert.equal(hm.visualMap.min, 0)
  assert.ok(hm.visualMap.max > 0)

  const all100Result = makeOneDimResult()
  all100Result.series[0].values.s_a.tgi = 100
  all100Result.series[0].values.s_b.tgi = 100
  const hmTgi = buildPortraitChartOption(selectCardViewModel(all100Result, makeDisplay({ chartType: 'HEATMAP', topN: 2 })), { metricMode: 'TGI', showTgi: true })
  assert.equal(hmTgi.visualMap.min, 50)
  assert.equal(hmTgi.visualMap.max, 150)

  const crossOpt = buildCrossHeatmapOption({
    rows: ['r1', 'r2'],
    columns: ['c1', 'c2'],
    data: [[1, 0, 0.4], [0, 1, 0.2]],
    metricMode: 'RATIO',
  })
  assert.equal(crossOpt.series[0].type, 'heatmap')
  assert.deepEqual(crossOpt.series[0].data[0], [1, 0, 0.4])
  assert.deepEqual(crossOpt.xAxis.data, ['c1', 'c2'])
  assert.deepEqual(crossOpt.yAxis.data, ['r1', 'r2'])
  assert.equal(crossOpt.visualMap.min, 0)
  assert.equal(crossOpt.visualMap.max, 0.4)

  const crossTgi = buildCrossHeatmapOption({
    rows: ['r1'],
    columns: ['c1'],
    data: [[0, 0, 100]],
    metricMode: 'TGI',
  })
  assert.equal(crossTgi.visualMap.min, 50)
  assert.equal(crossTgi.visualMap.max, 150)
})

function makeFeatureContext(overrides = {}) {
  const dimensionResult = {
    dimensionId: 'dim_feat',
    kind: 'PROPERTY',
    title: '属性分布',
    buckets: [],
    series: [
      {
        crowdId: 'target',
        name: '目标人群',
        role: 'TARGET',
        totalUsers: 100,
        sampledUsers: 100,
        denominator: 100,
        values: {},
        cellValues: {},
      },
    ],
    ratioBaseLabel: '人群总数',
    ratiosMayExceedTotal: false,
    bucketsTruncated: false,
    ...overrides.dimensionResult,
  }
  return { dimensionResult }
}

function putMetric(dimensionResult, key, metric, baseMetric, isCross = false) {
  if (isCross) {
    dimensionResult.series[0].cellValues[key] = metric
    if (baseMetric && dimensionResult.baselineSummary) dimensionResult.baselineSummary.cellValues[key] = baseMetric
  } else {
    dimensionResult.series[0].values[key] = metric
    if (baseMetric && dimensionResult.baselineSummary) dimensionResult.baselineSummary.values[key] = baseMetric
  }
}

runCase('7. PROPERTY RANGE/开区间/字符串空值/DATE 各粒度转换', () => {
  const rangeBucket = { key: 'r_1', kind: 'RANGE', label: '自定义区间名', range: { min: 10, max: 20 }, sortOrder: 1 }
  const rangeDim = deepFreeze(makePropertyDim('dim_age', 'age', 'number', { numericMode: 'CUSTOM', profileAsOf: '2026-12-20' }))
  const { dimensionResult } = makeFeatureContext({
    dimensionResult: {
      dimensionId: 'dim_age',
      profileAsOf: '2026-12-19',
      baselineSummary: { denominator: 200, values: { r_1: { count: 40, ratio: 0.2, tgi: 100 } }, cellValues: {} },
    },
  })
  putMetric(dimensionResult, 'r_1', { count: 30, ratio: 0.3, tgi: 150 }, { count: 40, ratio: 0.2, tgi: 100 })
  const feat = featureFromBucket(deepFreeze({ dimension: rangeDim, bucket: rangeBucket, dimensionResult }))
  assert.equal(feat.conditions.length, 2)
  assert.deepEqual(feat.conditions, [
    { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'GREATER_THAN_OR_EQUAL', propertyValue: 10 } },
    { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'LESS_THAN', propertyValue: 20 } },
  ])
  assert.equal(feat.bucketLabel, '自定义区间名')
  assert.equal(feat.title, 'age：自定义区间名')
  assert.equal(feat.ratio, 0.3)
  assert.equal(feat.count, 30)
  assert.equal(feat.tgi, 150)
  assert.equal(feat.baselineRatio, 0.2)
  assert.equal(feat.profileAsOf, '2026-12-20')
  assert.equal(feat.dimensionId, 'dim_age')
  assert.equal(feat.dimensionKind, 'PROPERTY')
  assert.match(feat.featureKey, /^f_[0-9a-f]{8}$/)

  const openBucket = { key: 'r_2', kind: 'RANGE', label: '<5', range: { min: null, max: 5 }, sortOrder: 2 }
  const { dimensionResult: dr2 } = makeFeatureContext()
  putMetric(dr2, 'r_2', { count: 10, ratio: 0.1, tgi: 90 })
  const openFeat = featureFromBucket({ dimension: rangeDim, bucket: openBucket, dimensionResult: dr2 })
  assert.deepEqual(openFeat.conditions, [
    { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'LESS_THAN', propertyValue: 5 } },
  ])
  assert.equal('baselineRatio' in openFeat, false)
  assert.equal(openFeat.profileAsOf, '2026-12-20')

  const strDim = makePropertyDim('dim_city', 'city', 'string')
  const emptyStrBucket = { key: 's_', kind: 'VALUE', label: '', sortOrder: 0 }
  assert.deepEqual(canAddFeatureForBucket({ dimension: strDim, bucket: emptyStrBucket }), { allowed: true })
  const { dimensionResult: drStr } = makeFeatureContext()
  putMetric(drStr, 's_', { count: 7, ratio: 0.07, tgi: 123.456 })
  const emptyStrFeat = featureFromBucket({ dimension: strDim, bucket: emptyStrBucket, dimensionResult: drStr })
  assert.deepEqual(emptyStrFeat.conditions, [
    { type: 'PROPERTY', filter: { propertyName: 'city', propertyType: 'string', compareType: 'EQUAL', propertyValue: '' } },
  ])
  assert.equal(emptyStrFeat.tgi, 123.46)
  assert.equal('profileAsOf' in emptyStrFeat, false)

  const numBucket = { key: 'n_0', kind: 'VALUE', label: '0', sortOrder: 0 }
  putMetric(dr2, 'n_0', { count: 10, ratio: 0.1, tgi: 100 })
  const numFeat = featureFromBucket({ dimension: makePropertyDim('d_age', 'age', 'number'), bucket: numBucket, dimensionResult: dr2 })
  assert.equal(numFeat.conditions[0].filter.propertyValue, 0)
  assert.equal(numFeat.conditions[0].filter.compareType, 'EQUAL')

  const boolDim = makePropertyDim('d_vip', 'is_vip', 'boolean')
  const bool1 = { key: 'b_1', kind: 'VALUE', label: '是', sortOrder: 0 }
  putMetric(dr2, 'b_1', { count: 10, ratio: 0.1, tgi: 100 })
  assert.equal(featureFromBucket({ dimension: boolDim, bucket: bool1, dimensionResult: dr2 }).conditions[0].filter.propertyValue, 1)
  const bool0 = { key: 'b_0', kind: 'VALUE', label: '否', sortOrder: 0 }
  putMetric(dr2, 'b_0', { count: 10, ratio: 0.1, tgi: 100 })
  assert.equal(featureFromBucket({ dimension: boolDim, bucket: bool0, dimensionResult: dr2 }).conditions[0].filter.propertyValue, 0)

  const dateCases = [
    ['WEEK', 'd_2026-12-21', ['2026-12-21', '2026-12-27']],
    ['MONTH', 'd_2026-12', ['2026-12-01', '2026-12-31']],
    ['MONTH', 'd_2027-02', ['2027-02-01', '2027-02-28']],
    ['MONTH', 'd_2024-02', ['2024-02-01', '2024-02-29']],
    ['YEAR', 'd_2026', ['2026-01-01', '2026-12-31']],
    ['DAY', 'd_2026-12-21', ['2026-12-21', '2026-12-21']],
  ]
  for (const [granularity, key, expectedRange] of dateCases) {
    const d = makePropertyDim('d_reg', 'reg_date', 'date', { dateGranularity: granularity })
    const b = { key, kind: 'VALUE', label: key.slice(2), sortOrder: 0 }
    assert.equal(canAddFeatureForBucket({ dimension: d, bucket: b }).allowed, true)
    const { dimensionResult: drDate } = makeFeatureContext()
    putMetric(drDate, key, { count: 12, ratio: 0.12, tgi: 130 })
    const f = featureFromBucket({ dimension: d, bucket: b, dimensionResult: drDate })
    assert.equal(f.conditions.length, 1)
    assert.deepEqual(f.conditions[0], {
      type: 'PROPERTY',
      filter: { propertyName: 'reg_date', propertyType: 'date', compareType: 'RANGE', propertyValue: expectedRange },
    })
  }
  const noneDateDim = makePropertyDim('d_reg_none', 'reg_date', 'date', { dateGranularity: 'NONE' })
  const noneBucket = { key: 'd_2026-12-21', kind: 'VALUE', label: '2026-12-21', sortOrder: 0 }
  putMetric(dr2, noneBucket.key, { count: 12, ratio: 0.12, tgi: 130 })
  const noneDateFeat = featureFromBucket({ dimension: noneDateDim, bucket: noneBucket, dimensionResult: dr2 })
  assert.equal(noneDateFeat.conditions[0].filter.compareType, 'EQUAL')
  assert.equal(noneDateFeat.conditions[0].filter.propertyValue, '2026-12-21')
})

runCase('7. UNKNOWN/OTHER/user_id/全量区间禁止加入特征组合', () => {
  const { dimensionResult } = makeFeatureContext()
  const propDim = makePropertyDim('d_city', 'city', 'string')
  for (const bucket of [
    { key: '__unknown__', label: '未知', kind: 'UNKNOWN', sortOrder: 90 },
    { key: '__other__', label: '其他', kind: 'OTHER', sortOrder: 91 },
  ]) {
    const res = canAddFeatureForBucket({ dimension: propDim, bucket })
    assert.equal(res.allowed, false)
    assert.equal(typeof res.reason, 'string')
    assert.throws(() => featureFromBucket({ dimension: propDim, bucket, dimensionResult }), /./)
  }
  assert.equal(canAddFeatureForBucket({ dimension: makePropertyDim('u', 'user_id'), bucket: { key: 's_a', kind: 'VALUE', label: 'a', sortOrder: 0 } }).allowed, false)
  assert.equal(canAddFeatureForBucket({
    dimension: makePropertyDim('a', 'age', 'number'),
    bucket: { key: 'r_full', kind: 'RANGE', label: '全部', range: { min: null, max: null }, sortOrder: 0 },
  }).allowed, false)
})

runCase('7. BEHAVIOR COUNT/SUM/EVENT_PROPERTY 特征转换精确语义', () => {
  const countDim = makeBehaviorDim('b_count', 'click', '2026-12-21', {
    filters: [{ propertyName: 'channel', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'app' }],
  })
  const countRange0 = { key: 'r_0', kind: 'RANGE', label: '0', range: { min: null, max: 1 }, sortOrder: 0 }
  assert.equal(canAddFeatureForBucket({ dimension: countDim, bucket: countRange0 }).allowed, true)
  const { dimensionResult: drB } = makeFeatureContext({ dimensionResult: { dimensionId: 'b_count', kind: 'BEHAVIOR' } })
  putMetric(drB, 'r_0', { count: 40, ratio: 0.4, tgi: 125 })
  const f0 = featureFromBucket({ dimension: countDim, bucket: countRange0, dimensionResult: drB })
  assert.equal(f0.conditions.length, 1)
  assert.deepEqual(f0.conditions[0], {
    type: 'BEHAVIOR',
    eventName: 'click',
    filters: [{ propertyName: 'channel', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'app' }],
    timeRange: ['2026-12-15', '2026-12-21'],
    aggregator: 'COUNT',
    compareType: 'LT',
    compareValue: 1,
  })
  assert.equal(f0.bucketLabel, '0')

  const n0 = { key: 'n_0', kind: 'VALUE', label: '0', sortOrder: 1 }
  putMetric(drB, 'n_0', { count: 40, ratio: 0.4, tgi: 125 })
  const fn0 = featureFromBucket({ dimension: countDim, bucket: n0, dimensionResult: drB })
  assert.equal(fn0.conditions[0].compareType, 'EQ')
  assert.equal(fn0.conditions[0].compareValue, 0)
  assert.equal(fn0.conditions[0].aggregator, 'COUNT')

  const countRangeHalf = { key: 'r_1', kind: 'RANGE', label: '1-2', range: { min: 1, max: 3 }, sortOrder: 2 }
  putMetric(drB, 'r_1', { count: 20, ratio: 0.2, tgi: 150 })
  const fHalf = featureFromBucket({ dimension: countDim, bucket: countRangeHalf, dimensionResult: drB })
  assert.equal(fHalf.conditions.length, 2)
  assert.equal(fHalf.conditions[0].compareType, 'GTE')
  assert.equal(fHalf.conditions[0].compareValue, 1)
  assert.equal(fHalf.conditions[1].compareType, 'LT')
  assert.equal(fHalf.conditions[1].compareValue, 3)

  const sumDim = makeBehaviorDim('b_sum', 'purchase', '2026-12-21', { metric: 'SUM', metricPropertyName: 'amount' })
  const sumRange = { key: 'r_2', kind: 'RANGE', label: '10~20', range: { min: 10, max: 20 }, sortOrder: 3 }
  putMetric(drB, 'r_2', { count: 15, ratio: 0.15, tgi: 180 })
  const fSum = featureFromBucket({ dimension: sumDim, bucket: sumRange, dimensionResult: drB })
  assert.equal(fSum.conditions.length, 2)
  assert.deepEqual(fSum.conditions.map(c => ({ aggregator: c.aggregator, metricPropertyName: c.metricPropertyName, compareType: c.compareType, compareValue: c.compareValue })), [
    { aggregator: 'SUM', metricPropertyName: 'amount', compareType: 'GTE', compareValue: 10 },
    { aggregator: 'SUM', metricPropertyName: 'amount', compareType: 'LT', compareValue: 20 },
  ])
  const sumOpenLower = { key: 'r_3', kind: 'RANGE', label: '<20', range: { min: null, max: 20 }, sortOrder: 4 }
  assert.equal(canAddFeatureForBucket({ dimension: sumDim, bucket: sumOpenLower }).allowed, false)
  assert.throws(() => featureFromBucket({ dimension: sumDim, bucket: sumOpenLower, dimensionResult: drB }), /SUM/)
  assert.equal(canAddFeatureForBucket({ dimension: sumDim, bucket: { key: 'n_0', kind: 'VALUE', label: '0', sortOrder: 5 } }).allowed, false)
  assert.equal(canAddFeatureForBucket({ dimension: sumDim, bucket: { key: 'n_5', kind: 'VALUE', label: '5', sortOrder: 6 } }).allowed, true)

  const reachDim = makeBehaviorDim('b_reach', 'view_page', '2026-12-21', {
    behaviorMode: 'EVENT_PROPERTY',
    propertyName: 'page',
    valueMode: 'REACH',
    filters: [{ propertyName: 'os', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'ios' }],
  })
  const reachBucket = { key: 's_app', kind: 'VALUE', label: 'app', sortOrder: 0 }
  assert.deepEqual(canAddFeatureForBucket({ dimension: reachDim, bucket: reachBucket }), { allowed: true })
  putMetric(drB, 's_app', { count: 50, ratio: 0.5, tgi: 140 })
  const fReach = featureFromBucket({ dimension: reachDim, bucket: reachBucket, dimensionResult: drB })
  assert.equal(fReach.conditions.length, 1)
  assert.equal(fReach.conditions[0].aggregator, 'DID')
  assert.equal('compareType' in fReach.conditions[0], false)
  assert.equal('compareValue' in fReach.conditions[0], false)
  assert.equal(fReach.conditions[0].filters.length, 2)
  assert.deepEqual(fReach.conditions[0].filters, [
    { propertyName: 'os', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'ios' },
    { propertyName: 'page', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'app' },
  ])
  assert.deepEqual(fReach.conditions[0].timeRange, ['2026-12-15', '2026-12-21'])

  const reachRangeBucket = { key: 'r_0', kind: 'RANGE', label: '0-10', range: { min: 0, max: 10 }, sortOrder: 1 }
  assert.equal(canAddFeatureForBucket({ dimension: reachDim, bucket: reachRangeBucket }).allowed, true)

  for (const valueMode of ['FIRST', 'LAST']) {
    const firstDim = makeBehaviorDim('b_first', 'view_page', '2026-12-21', { behaviorMode: 'EVENT_PROPERTY', propertyName: 'page', valueMode })
    const r = canAddFeatureForBucket({ dimension: firstDim, bucket: reachBucket })
    assert.equal(r.allowed, false)
    assert.match(r.reason || '', /首次|末次|REACH/)
  }
})

runCase('7. CROSS 特征转换与 crowdId 指定、无 TGI 抛错', () => {
  const crossDim = makeCrossDim('cross_feat', 'city', 'channel')
  const rowBucket = { key: 's_bj', label: 'R', kind: 'VALUE', sortOrder: 0 }
  const colBucket = { key: 's_x', label: 'C', kind: 'VALUE', sortOrder: 0 }
  const { dimensionResult } = makeFeatureContext({
    dimensionResult: {
      dimensionId: 'cross_feat',
      kind: 'CROSS',
      title: 'city × channel',
      profileAsOf: '2026-12-18',
      baselineSummary: { denominator: 1000, values: {}, cellValues: { 's_bj::s_x': { count: 50, ratio: 0.05, tgi: 100 } } },
    },
  })
  dimensionResult.series[0].cellValues['s_bj::s_x'] = { count: 25, ratio: 0.1, tgi: 200 }
  assert.deepEqual(canAddFeatureForBucket({ dimension: crossDim, rowBucket, columnBucket: colBucket }), { allowed: true })
  assert.equal(canAddFeatureForBucket({
    dimension: crossDim,
    rowBucket: { ...rowBucket, kind: 'OTHER', key: '__other__' },
    columnBucket: colBucket,
  }).allowed, false)

  const f = featureFromBucket({ dimension: crossDim, rowBucket, columnBucket: colBucket, dimensionResult })
  assert.equal(f.conditions.length, 2)
  assert.deepEqual(f.conditions, [
    { type: 'PROPERTY', filter: { propertyName: 'city', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'bj' } },
    { type: 'PROPERTY', filter: { propertyName: 'channel', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'x' } },
  ])
  assert.equal(f.bucketLabel, 'R × C')
  assert.equal(f.title, 'city × channel：R × C')
  assert.equal(f.ratio, 0.1)
  assert.equal(f.count, 25)
  assert.equal(f.tgi, 200)
  assert.equal(f.baselineRatio, 0.05)
  assert.equal(f.profileAsOf, '2026-12-18')

  const customTitleDim = { ...crossDim, title: '  自定义标题  ' }
  assert.equal(featureFromBucket({ dimension: customTitleDim, rowBucket, columnBucket: colBucket, dimensionResult }).title, '自定义标题：R × C')

  const f2 = featureFromBucket({ dimension: crossDim, rowBucket, columnBucket: colBucket, dimensionResult })
  assert.equal(f.featureKey, f2.featureKey)
  const colBucket2 = { key: 's_y', label: 'C2', kind: 'VALUE', sortOrder: 1 }
  dimensionResult.series[0].cellValues['s_bj::s_y'] = { count: 5, ratio: 0.05, tgi: 50 }
  const f3 = featureFromBucket({ dimension: crossDim, rowBucket, columnBucket: colBucket2, dimensionResult })
  assert.notEqual(f.featureKey, f3.featureKey)

  const dim2DifferentId = { ...crossDim, id: 'cross_feat_other_card_id' }
  assert.equal(featureFromBucket({ dimension: dim2DifferentId, rowBucket, columnBucket: colBucket, dimensionResult }).featureKey, f.featureKey)

  dimensionResult.series.push({ crowdId: 'comparison_0', name: '对比', role: 'COMPARISON', denominator: 10, totalUsers: 10, sampledUsers: 10, values: {}, cellValues: { 's_bj::s_x': { count: 3, ratio: 0.3, tgi: 150 } } })
  assert.equal(featureFromBucket({ dimension: crossDim, rowBucket, columnBucket: colBucket, dimensionResult, crowdId: 'comparison_0' }).count, 3)

  const noTgiResult = deepFreeze({
    ...makeFeatureContext().dimensionResult,
    series: [{ crowdId: 'target', name: 't', role: 'TARGET', totalUsers: 10, sampledUsers: 10, denominator: 10, values: { s_a: { count: 2, ratio: 0.2, tgi: null } } }],
  })
  assert.throws(() => featureFromBucket({
    dimension: makePropertyDim('d_no_tgi', 'city', 'string'),
    bucket: { key: 's_a', label: 'a', kind: 'VALUE', sortOrder: 0 },
    dimensionResult: noTgiResult,
  }), /TGI/)
})

runCase('7. buildFeatureCombinationRule 合并去重与 profileAsOf 规则', () => {
  const condA = { type: 'PROPERTY', filter: { propertyName: 'city', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'a' } }
  const condB = { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'GREATER_THAN_OR_EQUAL', propertyValue: 10 } }
  const condC = { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'LESS_THAN', propertyValue: 20 } }
  const f1 = { featureKey: 'f1', conditions: [condA, condB], profileAsOf: '2026-12-21' }
  const f2 = { featureKey: 'f2', conditions: [condB, condC], profileAsOf: '2026-12-21' }
  const rule = buildFeatureCombinationRule(deepFreeze([f1, f2]))
  assert.deepEqual(rule, {
    conditionGroups: [{ logic: 'AND', conditions: [condA, condB, condC] }],
    profileAsOf: '2026-12-21',
  })

  const mixed = buildFeatureCombinationRule([f1, { ...f2, profileAsOf: '2026-12-20' }])
  assert.equal('profileAsOf' in mixed, false)
  assert.deepEqual(mixed.conditionGroups[0].conditions, [condA, condB, condC])
  const oneMissing = buildFeatureCombinationRule([f1, { ...f2, profileAsOf: undefined }])
  assert.equal('profileAsOf' in oneMissing, false)

  assert.throws(() => buildFeatureCombinationRule([]), /至少选择 1 个特征/)
  assert.throws(() => buildFeatureCombinationRule(null), /至少选择 1 个特征/)
})

runCase('8. getSignificantFeatures 过滤/排序/canAdd 与象限线', () => {
  const ageDim = makePropertyDim('d_age', 'age', 'number')
  const firstDim = makeBehaviorDim('d_first', 'view_page', '2026-12-21', {
    behaviorMode: 'EVENT_PROPERTY',
    propertyName: 'page',
    valueMode: 'FIRST',
  })
  const dimensions = [ageDim, firstDim]

  const rAge = {
    dimensionId: 'd_age',
    kind: 'PROPERTY',
    title: '年龄',
    buckets: [
      { key: 's_a', label: 'A', kind: 'VALUE', sortOrder: 0 },
      { key: 's_tie', label: 'T', kind: 'VALUE', sortOrder: 1 },
      { key: 's_b', label: 'B', kind: 'VALUE', sortOrder: 2 },
      { key: 's_low_count', label: 'LC', kind: 'VALUE', sortOrder: 3 },
      { key: 's_low_ratio', label: 'LR', kind: 'VALUE', sortOrder: 4 },
      { key: 's_null_tgi', label: 'NT', kind: 'VALUE', sortOrder: 5 },
      { key: '__other__', label: '其他', kind: 'OTHER', sortOrder: 6 },
      { key: '__unknown__', label: '未知', kind: 'UNKNOWN', sortOrder: 7 },
    ],
    series: [{
      crowdId: 'target',
      name: '目标',
      role: 'TARGET',
      totalUsers: 1000,
      sampledUsers: 1000,
      denominator: 1000,
      values: {
        s_a: { count: 50, ratio: 0.05, tgi: 180 },
        s_tie: { count: 80, ratio: 0.08, tgi: 180 },
        s_b: { count: 20, ratio: 0.02, tgi: 150 },
        s_low_count: { count: 4, ratio: 0.5, tgi: 200 },
        s_low_ratio: { count: 50, ratio: 0.005, tgi: 300 },
        s_null_tgi: { count: 50, ratio: 0.05, tgi: null },
        __other__: { count: 100, ratio: 0.1, tgi: 500 },
        __unknown__: { count: 100, ratio: 0.1, tgi: 400 },
      },
    }],
    baselineSummary: {
      denominator: 2000,
      values: { s_a: { count: 50, ratio: 0.025, tgi: 100 } },
    },
    ratioBaseLabel: '人群总数',
    ratiosMayExceedTotal: false,
    bucketsTruncated: false,
  }
  const rFirst = {
    dimensionId: 'd_first',
    kind: 'BEHAVIOR',
    title: '首次页面',
    buckets: [{ key: 's_home', label: 'home', kind: 'VALUE', sortOrder: 0 }],
    series: [{
      crowdId: 'target',
      name: '目标',
      role: 'TARGET',
      totalUsers: 1000,
      sampledUsers: 1000,
      denominator: 1000,
      values: { s_home: { count: 100, ratio: 0.1, tgi: 200 } },
    }],
    ratioBaseLabel: '触达人数',
    ratiosMayExceedTotal: false,
    bucketsTruncated: false,
  }
  const rError = {
    ...rAge,
    dimensionId: 'd_err',
    error: 'SQL 执行失败',
    buckets: [{ key: 's_err', label: 'err', kind: 'VALUE', sortOrder: 0 }],
  }
  const rMissingDim = { ...rAge, dimensionId: 'd_not_in_config' }

  const items = getSignificantFeatures(deepFreeze([rError, rFirst, rAge, rMissingDim]), deepFreeze(dimensions), undefined, { minTargetRatio: 0.01, minCount: 5 })
  assert.deepEqual(items.map(i => i.bucket.key), ['s_home', 's_tie', 's_a', 's_b'])
  assert.deepEqual(items.map(i => i.tgi), [200, 180, 180, 150])
  assert.deepEqual(items.map(i => i.canAdd), [false, true, true, true])
  assert.equal(typeof items[0].addDisabledReason, 'string')
  assert.ok(items[0].addDisabledReason.length > 0)
  assert.equal('addDisabledReason' in items[1], false)
  assert.equal(items[2].baselineRatio, 0.025)
  assert.equal('baselineRatio' in items[3], false)
  assert.equal(items[2].title, '年龄 = A')
  assert.equal(items[2].dimension.id, 'd_age')
  assert.equal(items[2].dimensionResult.dimensionId, 'd_age')
  assert.match(items[2].featureKey, /^sf_[0-9a-f]{8}$/)

  const byCrowd = getSignificantFeatures([{
    ...rAge,
    series: [
      { ...rAge.series[0], crowdId: 'other_target', role: 'COMPARISON' },
      { ...rAge.series[0], crowdId: 'cmp_1', role: 'COMPARISON', values: { ...rAge.series[0].values, s_a: { count: 10, ratio: 0.05, tgi: 999 } } },
    ],
  }], dimensions, 'cmp_1', { minTargetRatio: 0.01, minCount: 5 })
  assert.ok(byCrowd.some(i => i.bucket.key === 's_a' && i.tgi === 999))

  const quad = computeScatterQuadrantLines([{ ratio: 0.2 }, { ratio: 0.4 }])
  assert.ok(Math.abs(quad.xMeanRatio - 0.3) < 1e-9)
  assert.equal(quad.tgiLine, 100)
  assert.deepEqual(computeScatterQuadrantLines([]), { xMeanRatio: 0, tgiLine: 100 })
})

runCase('9. moveDimensionInList / upsertFeatureList 纯函数', () => {
  const list = deepFreeze([makePropertyDim('a', 'city'), makePropertyDim('b', 'age', 'number'), makePropertyDim('c', 'is_vip', 'boolean')])
  const upFirst = moveDimensionInList(list, 'a', 'UP')
  assert.notEqual(upFirst, list)
  assert.deepEqual(upFirst.map(d => d.id), ['a', 'b', 'c'])

  const upMid = moveDimensionInList(list, 'b', 'UP')
  assert.deepEqual(upMid.map(d => d.id), ['b', 'a', 'c'])
  assert.deepEqual(list.map(d => d.id), ['a', 'b', 'c'])

  const downLast = moveDimensionInList(list, 'c', 'DOWN')
  assert.deepEqual(downLast.map(d => d.id), ['a', 'b', 'c'])
  const downFirst = moveDimensionInList(list, 'a', 'DOWN')
  assert.deepEqual(downFirst.map(d => d.id), ['b', 'a', 'c'])
  const missing = moveDimensionInList(list, 'zzz', 'UP')
  assert.notEqual(missing, list)
  assert.deepEqual(missing.map(d => d.id), ['a', 'b', 'c'])

  const featA = { featureKey: 'fa', title: 'A' }
  const featB = { featureKey: 'fb', title: 'B' }
  const featA2 = { featureKey: 'fa', title: 'A2' }
  const initial = deepFreeze([featA, featB])
  const replaced = upsertFeatureList(initial, featA2)
  assert.equal(replaced.length, 2)
  assert.equal(replaced[0], featA2)
  assert.equal(replaced[1], featB)
  const appended = upsertFeatureList(initial, { featureKey: 'fc', title: 'C' })
  assert.equal(appended.length, 3)
  assert.equal(appended[2].featureKey, 'fc')
})

runCase('9. mergeTemplateDimensions ADD/REPLACE/去重/上限/id 冲突且不 mutate 入参', () => {
  const current = deepFreeze(Array.from({ length: 11 }, (_, i) => makePropertyDim(`cur_${i}`, `prop_${i}`, 'string')))
  const incoming = deepFreeze([makePropertyDim('in_11', 'prop_11', 'string')])
  const okAdd = mergeTemplateDimensions(current, incoming, 'ADD')
  assert.equal(okAdd.error, undefined)
  assert.equal(okAdd.dimensions.length, 12)
  assert.equal(current.length, 11)

  const overflowIncoming = deepFreeze([makePropertyDim('in_12', 'prop_12', 'string')])
  const overflow = mergeTemplateDimensions(deepFreeze([...current, makePropertyDim('cur_11', 'prop_11', 'string')]), overflowIncoming, 'ADD')
  assert.ok(overflow.error)
  assert.match(overflow.error, /12/)
  assert.equal(overflow.dimensions.length, 12)

  const dupProp = mergeTemplateDimensions(current, deepFreeze([makePropertyDim('other_id', 'prop_0', 'string')]), 'ADD')
  assert.ok(dupProp.error)
  assert.equal(dupProp.dimensions.length, 11)

  const smallCurrent = deepFreeze(current.slice(0, 2))
  const clashIdIncoming = deepFreeze([makePropertyDim('cur_0', 'age', 'number'), makePropertyDim('cur_1', 'score', 'float'), makePropertyDim('cur_0', 'city', 'string')])
  const uniqueIds = mergeTemplateDimensions(smallCurrent, clashIdIncoming, 'ADD')
  assert.equal(uniqueIds.error, undefined)
  assert.equal(uniqueIds.dimensions.length, 5)
  const ids = uniqueIds.dimensions.map(d => d.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(ids.slice(-3), ['cur_0__tpl', 'cur_1__tpl', 'cur_0__tpl_'])
  assert.equal(clashIdIncoming[0].id, 'cur_0')
  assert.equal(clashIdIncoming[0].propertyName, 'age')

  const cross1 = makeCrossDim('cx1')
  assert.ok(mergeTemplateDimensions([cross1], [makeCrossDim('cx2')], 'ADD').error)
  const behavCurrent = Array.from({ length: 6 }, (_, i) => makeBehaviorDim(`bb${i}`))
  assert.match(mergeTemplateDimensions(behavCurrent, [makeBehaviorDim('bb6')], 'ADD').error || '', /6/)

  const replace = mergeTemplateDimensions(current, deepFreeze([makePropertyDim('r1', 'city', 'string', { display: { chartType: 'PIE', topN: 5 } })]), 'REPLACE')
  assert.equal(replace.error, undefined)
  assert.equal(replace.dimensions.length, 1)
  assert.deepEqual(replace.dimensions[0].display, {
    chartType: 'PIE',
    viewMode: 'INDEPENDENT',
    sortRule: 'DEFAULT',
    topN: 5,
    showTgi: true,
    metricMode: 'RATIO',
  })
})

runCase('9. requestToDraft / parseStoredPortraitDraft / parseIncomingAudience', () => {
  const req = {
    appId: 'app_77',
    target: { type: 'SEGMENT', segmentId: 'seg_100' },
    comparisons: [
      {
        type: 'RULE',
        rule: makeValidRule('age', 'number', 'EQUAL', 0),
      },
    ],
    dimensions: [makePropertyDim('dim_age_q', 'age', 'number')],
    sampleRate: 0.5,
    profileAsOf: '2026-12-20',
    enableTgi: true,
  }
  const draft = requestToDraft(deepFreeze(req))
  assert.equal(draft.target.localId, 'target-audience')
  assert.equal(draft.target.name, '目标人群')
  assert.equal(draft.target.source, 'SEGMENT')
  assert.equal(draft.target.segmentId, 'seg_100')
  assert.deepEqual(draft.target.rule, { conditionGroups: [{ logic: 'AND', conditions: [] }] })
  assert.equal(draft.comparisons.length, 1)
  assert.equal(draft.comparisons[0].localId, 'comparison-0')
  assert.equal(draft.comparisons[0].name, '对比人群1')
  assert.equal(draft.comparisons[0].source, 'RULE')
  assert.equal(draft.sampleRate, 0.5)
  assert.equal(draft.enableTgi, true)
  assert.deepEqual(draft.tgiBaseline, { type: 'ALL' })
  assert.equal(draft.appId, 'app_77')
  assert.equal(draft.profileAsOf, '2026-12-20')
  assert.equal(draft.dimensions[0].display.topN, 20)
  assert.equal(validatePortraitDraft(draft, { userProperties, eventProperties, now: FIXED_NOW }), null)

  assert.equal(parseStoredPortraitDraft('not json'), null)
  assert.equal(parseStoredPortraitDraft('{"foo":1}'), null)
  assert.equal(parseStoredPortraitDraft(''), null)
  assert.equal(parseStoredPortraitDraft(null), null)
  assert.equal(parseStoredPortraitDraft('{"target":{},"comparisons":{}}'), null)
  const stored = parseStoredPortraitDraft(JSON.stringify(draft))
  assert.deepEqual(stored, draft)
  const partialStored = parseStoredPortraitDraft(JSON.stringify({ target: draft.target, comparisons: [], dimensions: [] }))
  assert.equal(partialStored.sampleRate, 1)
  assert.equal(partialStored.enableTgi, false)

  const incomingRaw = JSON.stringify({
    name: '  活动人群  ',
    rule: {
      conditionGroups: [{
        logic: 'AND',
        conditions: [{ type: 'BEHAVIOR', eventName: ' click ', aggregator: 'DID', compareType: 'EQ', compareValue: 5, filters: [], timeRange: ['2026-12-01', '2026-12-10'] }],
      }],
    },
  })
  const incoming = parseIncomingAudience(incomingRaw)
  assert.deepEqual(incoming, {
    name: '活动人群',
    rule: {
      conditionGroups: [{
        logic: 'AND',
        conditions: [{ type: 'BEHAVIOR', eventName: 'click', aggregator: 'DID', timeRange: ['2026-12-01', '2026-12-10'] }],
      }],
    },
  })
  assert.equal(parseIncomingAudience('{bad'), null)
  assert.equal(parseIncomingAudience('{"name":"x"}'), null)
  assert.equal(parseIncomingAudience('null'), null)
})

runCase('fix#1. 非 SUM 规则条件（COUNT/DID/DID_NOT）残留 metricPropertyName 校验通过且 buildPortraitQuery 剥除', () => {
  const nonEmptyEventProps = [
    { propertyName: 'amount', propertyType: 'float' },
    { propertyName: 'os', propertyType: 'string' },
  ]
  const cases = [
    { aggregator: 'COUNT', compareType: 'GTE', compareValue: 2, metricPropertyName: 'os' },
    { aggregator: 'DID', metricPropertyName: 'os' },
    { aggregator: 'DID_NOT', metricPropertyName: 'os' },
  ]
  for (const item of cases) {
    const cond = {
      type: 'BEHAVIOR',
      eventName: 'purchase',
      timeRange: ['2026-12-15', '2026-12-21'],
      ...item,
    }
    const draft = makeValidDraft()
    draft.target.rule.conditionGroups[0].conditions = [cond]
    assert.equal(
      validatePortraitDraft(deepFreeze(draft), { userProperties, eventProperties: nonEmptyEventProps, now: FIXED_NOW }),
      null,
      `aggregator ${item.aggregator} with residual metricPropertyName should pass`,
    )
    const q = buildPortraitQuery(draft)
    assert.equal(q.target.rule.conditionGroups[0].conditions.length, 1)
    const builtCond = q.target.rule.conditionGroups[0].conditions[0]
    assert.equal(builtCond.aggregator, item.aggregator)
    assert.equal('metricPropertyName' in builtCond, false, `buildPortraitQuery should strip metricPropertyName for ${item.aggregator}`)
    assert.equal('compareType' in builtCond, item.aggregator === 'COUNT')
  }
})

runCase('fix#1. 合法 SUM 规则/维度在空 eventProperties 下不误报，非空时仍严格校验指标属性', () => {
  const nonEmptyEventProps = [
    { propertyName: 'amount', propertyType: 'float' },
    { propertyName: 'os', propertyType: 'string' },
  ]
  const makeSumRuleDraft = (metricPropertyName) => {
    const draft = makeValidDraft()
    draft.target.rule.conditionGroups[0].conditions = [{
      type: 'BEHAVIOR',
      eventName: 'purchase',
      aggregator: 'SUM',
      compareType: 'GTE',
      compareValue: 10,
      metricPropertyName,
      timeRange: ['2026-12-15', '2026-12-21'],
    }]
    return draft
  }
  const makeSumDimDraft = (metricPropertyName) => {
    const draft = makeValidDraft()
    draft.dimensions = [makeBehaviorDim('b_sum_fix1', 'purchase', '2026-12-21', {
      metric: 'SUM',
      metricPropertyName,
    })]
    return draft
  }

  for (const emptyProps of [[], undefined]) {
    assert.equal(validatePortraitDraft(deepFreeze(makeSumRuleDraft('amount')), { userProperties, eventProperties: emptyProps, now: FIXED_NOW }), null)
    assert.equal(validatePortraitDraft(deepFreeze(makeSumDimDraft('amount')), { userProperties, eventProperties: emptyProps, now: FIXED_NOW }), null)
    const tgiDraft = makeValidDraft()
    tgiDraft.enableTgi = true
    tgiDraft.tgiBaseline = { type: 'RULE', rule: makeSumRuleDraft('amount').target.rule }
    assert.equal(validatePortraitDraft(deepFreeze(tgiDraft), { userProperties, eventProperties: emptyProps, now: FIXED_NOW }), null)
    assert.notEqual(validatePortraitDraft(makeSumRuleDraft(''), { userProperties, eventProperties: emptyProps, now: FIXED_NOW }), null)
    assert.notEqual(validatePortraitDraft(makeSumRuleDraft(undefined), { userProperties, eventProperties: emptyProps, now: FIXED_NOW }), null)
    assert.notEqual(validatePortraitDraft(makeSumDimDraft(''), { userProperties, eventProperties: emptyProps, now: FIXED_NOW }), null)
    assert.notEqual(validatePortraitDraft(makeSumDimDraft(undefined), { userProperties, eventProperties: emptyProps, now: FIXED_NOW }), null)
  }

  assert.equal(validatePortraitDraft(makeSumRuleDraft('amount'), { userProperties, eventProperties: nonEmptyEventProps, now: FIXED_NOW }), null)
  assert.equal(validatePortraitDraft(makeSumDimDraft('amount'), { userProperties, eventProperties: nonEmptyEventProps, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft(makeSumRuleDraft('os'), { userProperties, eventProperties: nonEmptyEventProps, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft(makeSumDimDraft('os'), { userProperties, eventProperties: nonEmptyEventProps, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft(makeSumRuleDraft('not_exist_metric'), { userProperties, eventProperties: nonEmptyEventProps, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft(makeSumRuleDraft(''), { userProperties, eventProperties: nonEmptyEventProps, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft(makeSumRuleDraft(undefined), { userProperties, eventProperties: nonEmptyEventProps, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft(makeSumDimDraft(''), { userProperties, eventProperties: nonEmptyEventProps, now: FIXED_NOW }), null)
  assert.notEqual(validatePortraitDraft(makeSumDimDraft(undefined), { userProperties, eventProperties: nonEmptyEventProps, now: FIXED_NOW }), null)
})

runCase('fix#1. BEHAVIOR_METRIC COUNT 维度残留 metricPropertyName 不误报', () => {
  const nonEmptyEventProps = [
    { propertyName: 'amount', propertyType: 'float' },
    { propertyName: 'os', propertyType: 'string' },
  ]
  const draft = makeValidDraft()
  draft.dimensions = [
    makeBehaviorDim('b_count_res', 'purchase', '2026-12-21', { metric: 'COUNT', metricPropertyName: 'os' }),
    makeBehaviorDim('b_count_res2', 'purchase', '2026-12-21', { metric: 'COUNT', metricPropertyName: 'not_loaded_prop' }),
  ]
  assert.equal(
    validatePortraitDraft(deepFreeze(draft), { userProperties, eventProperties: nonEmptyEventProps, now: FIXED_NOW }),
    null,
  )
  assert.equal(buildPortraitQuery(draft).dimensions.length, 2)
})

runCase('patchDimensionDisplayInList 只合并匹配 id 的 display，保留其它字段且不 mutate 原数组', () => {
  const list = [
    makePropertyDim('pd_1', 'city', 'string', { display: { chartType: 'COLUMN', topN: 20 } }),
    makePropertyDim('pd_2', 'age', 'number', { display: { chartType: 'COLUMN', topN: 20 } }),
  ]
  const snapshotBefore = JSON.parse(JSON.stringify(list))
  deepFreeze(list)

  const next = utils.patchDimensionDisplayInList(list, 'pd_2', { chartType: 'BAR', topN: 5 })
  assert.notEqual(next, list)
  assert.equal(next.length, 2)
  assert.equal(next[0], list[0])
  assert.notEqual(next[1], list[1])
  assert.notEqual(next[1].display, list[1].display)
  assert.equal(next[1].display.chartType, 'BAR')
  assert.equal(next[1].display.topN, 5)
  assert.equal(next[1].display.viewMode, 'INDEPENDENT')
  assert.equal(next[1].display.sortRule, 'DEFAULT')
  assert.equal(next[1].propertyName, 'age')
  assert.deepEqual(JSON.parse(JSON.stringify(list)), snapshotBefore)

  const untouched = utils.patchDimensionDisplayInList(list, 'missing_id', { topN: 3 })
  assert.notEqual(untouched, list)
  assert.equal(untouched[0], list[0])
  assert.equal(untouched[1], list[1])
})

runCase('patchAllDimensionViewModeInList 把所有项 display.viewMode 改为指定值且保留 chartType/topN', () => {
  const list = [
    makePropertyDim('pd_a', 'city', 'string', { display: { chartType: 'PIE', topN: 10, viewMode: 'INDEPENDENT' } }),
    makeCrossDim('cd_a', 'city', 'is_vip', { display: { chartType: 'HEATMAP', topN: 15, viewMode: 'INDEPENDENT' } }),
  ]
  const snapshotBefore = JSON.parse(JSON.stringify(list))
  deepFreeze(list)

  const next = utils.patchAllDimensionViewModeInList(list, 'MERGED')
  assert.notEqual(next, list)
  assert.equal(next.length, 2)
  for (let i = 0; i < list.length; i++) {
    assert.notEqual(next[i], list[i])
    assert.notEqual(next[i].display, list[i].display)
    assert.equal(next[i].display.viewMode, 'MERGED')
    assert.equal(next[i].display.chartType, list[i].display.chartType)
    assert.equal(next[i].display.topN, list[i].display.topN)
  }
  assert.deepEqual(JSON.parse(JSON.stringify(list)), snapshotBefore)

  const empty = []
  const nextEmpty = utils.patchAllDimensionViewModeInList(empty, 'MERGED')
  assert.deepEqual(nextEmpty, [])
  assert.notEqual(nextEmpty, empty)
})

runCase('rule-readiness: hasReadyFilterValue 边界值与空字符串/空格判断', () => {
  const { hasReadyFilterValue } = require('../apps/frontend/src/pages/user-analysis/portrait/components/rule-readiness.ts')
  assert.equal(hasReadyFilterValue(''), false)
  assert.equal(hasReadyFilterValue('   '), false)
  assert.equal(hasReadyFilterValue(null), false)
  assert.equal(hasReadyFilterValue(undefined), false)
  assert.equal(hasReadyFilterValue(0), true)
  assert.equal(hasReadyFilterValue(false), true)
  assert.equal(hasReadyFilterValue(' ok '), true)
  assert.equal(hasReadyFilterValue([]), false)
  assert.equal(hasReadyFilterValue([0, 100]), true)
  assert.equal(hasReadyFilterValue(['a', '']), false)
})

runCase('rule-readiness: 空属性值/全空格、空条件组、行为筛选空值与 RANGE 不完整均被拦截', () => {
  const { getRuleReadinessError, isAudienceReadyForQuery } = require('../apps/frontend/src/pages/user-analysis/portrait/components/rule-readiness.ts')
  const propRule = value => ({
    conditionGroups: [{
      logic: 'AND',
      conditions: [{ type: 'PROPERTY', filter: { propertyName: 'city', propertyType: 'string', compareType: 'EQUAL', propertyValue: value } }],
    }],
  })
  for (const badVal of ['', '   ']) {
    const err = getRuleReadinessError(propRule(badVal))
    assert.equal(typeof err, 'string')
    assert.ok(err.length > 0)
    assert.equal(isAudienceReadyForQuery({ source: 'RULE', rule: propRule(badVal) }), false)
  }

  const groupWithEmptyGroup = {
    conditionGroups: [
      propRule('上海').conditionGroups[0],
      { logic: 'AND', conditions: [] },
    ],
  }
  const groupErr = getRuleReadinessError(groupWithEmptyGroup)
  assert.equal(typeof groupErr, 'string')
  assert.ok(groupErr.includes('为空'), `expected 为空 in ${groupErr}`)
  assert.equal(isAudienceReadyForQuery({ source: 'RULE', rule: groupWithEmptyGroup }), false)

  const behaviorRuleWithFilters = filters => ({
    conditionGroups: [{
      logic: 'AND',
      conditions: [{
        type: 'BEHAVIOR',
        eventName: 'purchase',
        aggregator: 'DID',
        timeRange: ['2026-12-15', '2026-12-21'],
        filters,
      }],
    }],
  })
  const filterValErr = getRuleReadinessError(behaviorRuleWithFilters([
    { propertyName: 'os', propertyType: 'string', compareType: 'EQUAL', propertyValue: '' },
  ]))
  assert.equal(typeof filterValErr, 'string')
  assert.ok(filterValErr.includes('筛选'))
  assert.notEqual(getRuleReadinessError(behaviorRuleWithFilters('bad')), null)
  assert.equal(getRuleReadinessError(behaviorRuleWithFilters([
    { propertyName: 'os', propertyType: 'string', compareType: 'EQUAL', propertyValue: 'iOS' },
  ])), null)

  const rangeBad = {
    conditionGroups: [{
      logic: 'AND',
      conditions: [{ type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'RANGE', propertyValue: [0] } }],
    }],
  }
  assert.notEqual(getRuleReadinessError(rangeBad), null)
  const rangeOk = JSON.parse(JSON.stringify(rangeBad))
  rangeOk.conditionGroups[0].conditions[0].filter.propertyValue = [0, 60]
  assert.equal(getRuleReadinessError(rangeOk), null)

  assert.equal(isAudienceReadyForQuery({ source: 'SEGMENT', segmentId: '   ' }), false)
  assert.equal(isAudienceReadyForQuery({ source: 'SEGMENT', segmentId: 'seg_1' }), true)
})

runCase('rule-readiness: 合法数值 0 属性 + 合法 COUNT/SUM 行为条件返回 null 且可查询', () => {
  const { getRuleReadinessError, isAudienceReadyForQuery } = require('../apps/frontend/src/pages/user-analysis/portrait/components/rule-readiness.ts')
  const goodRule = {
    conditionGroups: [
      {
        logic: 'AND',
        conditions: [
          { type: 'PROPERTY', filter: { propertyName: 'age', propertyType: 'number', compareType: 'GREATER_THAN_OR_EQUAL', propertyValue: 0 } },
          {
            type: 'BEHAVIOR',
            eventName: 'purchase',
            aggregator: 'COUNT',
            compareType: 'GTE',
            compareValue: 0,
            timeRange: ['2026-12-15', '2026-12-21'],
            filters: [{ propertyName: 'amount', propertyType: 'float', compareType: 'GREATER_THAN', propertyValue: 0 }],
          },
          {
            type: 'BEHAVIOR',
            eventName: 'recharge',
            aggregator: 'SUM',
            metricPropertyName: 'amount',
            compareType: 'GT',
            compareValue: 0.5,
            timeRange: ['2026-12-15', '2026-12-21'],
          },
        ],
      },
    ],
  }
  assert.equal(getRuleReadinessError(goodRule), null)
  assert.equal(isAudienceReadyForQuery({ source: 'RULE', rule: goodRule }), true)

  const badCount = JSON.parse(JSON.stringify(goodRule))
  badCount.conditionGroups[0].conditions[1].compareValue = -1
  assert.notEqual(getRuleReadinessError(badCount), null)
  badCount.conditionGroups[0].conditions[1].compareValue = 1.5
  assert.notEqual(getRuleReadinessError(badCount), null)

  const badSum = JSON.parse(JSON.stringify(goodRule))
  badSum.conditionGroups[0].conditions[2].metricPropertyName = '  '
  assert.notEqual(getRuleReadinessError(badSum), null)

  const badTime = JSON.parse(JSON.stringify(goodRule))
  badTime.conditionGroups[0].conditions[1].timeRange = ['2026-12-21', '2026-12-15']
  assert.notEqual(getRuleReadinessError(badTime), null)
})

runCase('chart-export: buildCardExportOptions TABLE 导出多人群柱状兜底', () => {
  const { buildCardExportOptions } = require('../apps/frontend/src/pages/user-analysis/portrait/chart-export.ts')
  const res = deepFreeze(makeOneDimResult())
  const items = buildCardExportOptions(res, makeDisplay({ chartType: 'TABLE', viewMode: 'INDEPENDENT' }), true)
  assert.equal(items.length, 1)
  assert.ok(items[0].option.xAxis)
  assert.ok(Array.isArray(items[0].option.series))
  assert.equal(items[0].option.series[0].type, 'bar')
  assert.ok(items[0].title.includes(res.title))
})

runCase('chart-export: buildCardExportOptions CROSS 独立 HEATMAP 按人群各出一张热力图', () => {
  const { buildCardExportOptions } = require('../apps/frontend/src/pages/user-analysis/portrait/chart-export.ts')
  const cross = {
    ...makeOneDimResult(),
    dimensionId: 'cross_exp',
    kind: 'CROSS',
    title: '城市 × 会员',
    buckets: [],
    rowBuckets: [
      { key: 'r1', label: '北京', kind: 'VALUE', sortOrder: 0 },
    ],
    columnBuckets: [
      { key: 'c1', label: '是', kind: 'VALUE', sortOrder: 0 },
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
        cellValues: { 'r1::c1': { count: 20, ratio: 0.2, tgi: 200 } },
      },
      {
        crowdId: 'comparison_0',
        name: '对比人群1',
        role: 'COMPARISON',
        totalUsers: 100,
        sampledUsers: 80,
        denominator: 80,
        values: {},
        cellValues: { 'r1::c1': { count: 8, ratio: 0.1, tgi: 100 } },
      },
    ],
  }
  const items = buildCardExportOptions(deepFreeze(cross), makeDisplay({ chartType: 'HEATMAP', viewMode: 'INDEPENDENT', metricMode: 'TGI' }), true)
  assert.equal(items.length, 2)
  assert.equal(items[0].option.series[0].type, 'heatmap')
  assert.equal(items[1].option.series[0].type, 'heatmap')
  assert.ok(items[0].title.includes('目标人群'))
  assert.deepEqual(items[0].option.series[0].data, [[0, 0, 200]])
  assert.deepEqual(items[1].option.series[0].data, [[0, 0, 100]])
})

runCase('chart-export: buildCardExportOptions 合并视图 DONUT 回退多人群柱状', () => {
  const { buildCardExportOptions } = require('../apps/frontend/src/pages/user-analysis/portrait/chart-export.ts')
  const res = deepFreeze(makeOneDimResult())
  const items = buildCardExportOptions(res, makeDisplay({ chartType: 'DONUT', viewMode: 'MERGED' }), true)
  assert.equal(items.length, 1)
  assert.ok(Array.isArray(items[0].option.series))
  assert.equal(items[0].option.series.length, 2)
  assert.ok(items[0].option.series.every(s => s.type === 'bar'))
})

runCase('chart-export: buildCardExportOptions 维度报错返回空数组', () => {
  const { buildCardExportOptions } = require('../apps/frontend/src/pages/user-analysis/portrait/chart-export.ts')
  const res = { ...makeOneDimResult(), error: 'boom' }
  const items = buildCardExportOptions(deepFreeze(res), makeDisplay({ chartType: 'COLUMN' }), true)
  assert.deepEqual(items, [])
})

runCase('IM-5 饼图/环形图 TGI 视图扇形面积恒用占比 ratio，Tooltip 同时展示占比与 TGI', () => {
  for (const chartType of ['DONUT', 'PIE']) {
    const baseRes = makeOneDimResult()
    const customRes = {
      ...baseRes,
      buckets: [
        { key: 'b1', label: '桶一', kind: 'VALUE', sortOrder: 0 },
        { key: 'b2', label: '桶二', kind: 'VALUE', sortOrder: 1 },
        { key: 'b3', label: '桶三', kind: 'VALUE', sortOrder: 2 },
      ],
      series: [{
        crowdId: 'target',
        name: '目标人群',
        role: 'TARGET',
        totalUsers: 1000,
        sampledUsers: 1000,
        denominator: 1000,
        values: {
          b1: { count: 100, ratio: 0.1, tgi: 200 },
          b2: { count: 200, ratio: 0.2, tgi: 100 },
          b3: { count: 700, ratio: 0.7, tgi: 50 },
        },
      }],
    }
    const vm = selectCardViewModel(customRes, makeDisplay({ viewMode: 'INDEPENDENT', chartType, topN: 10 }))
    const opt = buildPortraitChartOption(vm, { metricMode: 'TGI', showTgi: true, onlyCrowdId: 'target' })
    assert.deepEqual(opt.series[0].data.map(d => d.value), [0.1, 0.2, 0.7], `${chartType} TGI 模式切片 value 必须是 ratio 0.1/0.2 而不是 TGI 200/100`)
    assert.equal(opt.series[0].data[0].tgi, 200)
    assert.equal(opt.series[0].data[1].tgi, 100)
    const tipHtml = opt.tooltip.formatter({ name: '桶一', value: 0.1, data: opt.series[0].data[0], dataIndex: 0 })
    assert.ok(tipHtml.includes('桶一'), `tooltip 含名称: ${tipHtml}`)
    assert.ok(tipHtml.includes('10.00%'), `tooltip 含占比百分比: ${tipHtml}`)
    assert.ok(tipHtml.includes('200'), `tooltip 含 TGI 数值: ${tipHtml}`)

    const optRatioOnly = buildPortraitChartOption(vm, { metricMode: 'RATIO', showTgi: false, onlyCrowdId: 'target' })
    const tipRatioOnly = optRatioOnly.tooltip.formatter({ name: '桶一', value: 0.1, data: optRatioOnly.series[0].data[0], dataIndex: 0 })
    assert.ok(tipRatioOnly.includes('10.00%'))
    assert.ok(!tipRatioOnly.includes('TGI'), '未开启 TGI 时饼/环 tooltip 不展示 TGI 行')
  }

  const tgiCol = buildPortraitChartOption(
    selectCardViewModel(makeOneDimResult(), makeDisplay({ viewMode: 'MERGED', chartType: 'COLUMN', topN: 2, sortRule: 'RATIO_DESC' })),
    { metricMode: 'TGI', showTgi: true },
  )
  assert.deepEqual(tgiCol.series[0].data, [150, 200, 62.5], 'COLUMN TGI 模式仍画 TGI 柱值并带 100 基准线')
  assert.deepEqual(tgiCol.series[0].markLine.data, [{ yAxis: 100 }])
})

runCase('C8 buildPortraitQuery 剥离 COUNT 行为维度残留 metricPropertyName，SUM 保留', () => {
  const draft = makeValidDraft()
  draft.dimensions = [{
    id: 'bm_count',
    kind: 'BEHAVIOR',
    behaviorMode: 'BEHAVIOR_METRIC',
    eventName: 'purchase',
    metric: 'COUNT',
    metricPropertyName: 'amount',
    numericMode: 'DEFAULT',
    timeRange: ['2026-12-01', '2026-12-21'],
    display: makeDisplay({ chartType: 'COLUMN' }),
  }, {
    id: 'bm_sum',
    kind: 'BEHAVIOR',
    behaviorMode: 'BEHAVIOR_METRIC',
    eventName: 'purchase',
    metric: 'SUM',
    metricPropertyName: 'amount',
    numericMode: 'DEFAULT',
    timeRange: ['2026-12-01', '2026-12-21'],
    display: makeDisplay({ chartType: 'COLUMN' }),
  }]
  const query = buildPortraitQuery(draft)
  assert.equal(Object.prototype.hasOwnProperty.call(query.dimensions[0], 'metricPropertyName'), false, 'COUNT 维度不得携带 metricPropertyName 键')
  assert.equal(query.dimensions[1].metricPropertyName, 'amount', 'SUM 维度保留 metricPropertyName')
})

runCase('C6 appendCustomBucket 开放尾区间收口不重叠且普通递增逻辑不变', () => {
  const appendCustomBucket = utils.appendCustomBucket
  assert.equal(typeof appendCustomBucket, 'function')
  const init = [{ min: 0, max: 100 }, { min: 100, max: null }]
  const next1 = appendCustomBucket(init)
  assert.deepEqual(next1, [{ min: 0, max: 100 }, { min: 100, max: 200 }, { min: 200, max: null }])
  const next2 = appendCustomBucket(next1)
  assert.deepEqual(next2, [{ min: 0, max: 100 }, { min: 100, max: 200 }, { min: 200, max: 300 }, { min: 300, max: null }])
  assert.deepEqual(init[1], { min: 100, max: null }, '不修改入参数组')
  assert.deepEqual(appendCustomBucket([{ min: null, max: null }]), [{ min: null, max: 100 }, { min: 100, max: null }])
  const closedLast = appendCustomBucket([{ min: 0, max: 50 }])
  assert.deepEqual(closedLast, [{ min: 0, max: 50 }, { min: 50, max: null }])
  const maxFull = Array.from({ length: 20 }, (_, i) => ({ min: i, max: i + 1 }))
  assert.deepEqual(appendCustomBucket(maxFull), maxFull, '达到 20 个上限时不追加')
})

runCase('IM-9 updateSearchReportId replace 语义移除/写入 reportId 并保留其它 query 参数', () => {
  const fn = utils.updateSearchReportId
  assert.equal(typeof fn, 'function')
  assert.equal(fn('?appId=app1&reportId=r-1&foo=bar'), '?appId=app1&foo=bar')
  assert.equal(fn('?reportId=r-1'), '')
  assert.equal(fn(''), '')
  assert.equal(fn('?appId=app1', 'r-2'), '?appId=app1&reportId=r-2')
  const updated = new URLSearchParams(fn('?reportId=r-1&appId=app1', 'r-3'))
  assert.equal(updated.get('reportId'), 'r-3')
  assert.equal(updated.get('appId'), 'app1')
})

console.log(`user-portrait-page.test.cjs: all ${passed} cases passed`)
