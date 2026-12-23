const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { test } = require('node:test')
const { resolve } = require('node:path')

require('ts-node').register({ transpileOnly: true, skipProject: true, compilerOptions: {
  target: 'ES2022', module: 'CommonJS', moduleResolution: 'node', esModuleInterop: true, jsx: 'react',
} })
require('tsconfig-paths').register({ baseUrl: resolve(__dirname, '../apps/frontend'), paths: {
  '@pages/*': ['src/pages/*'], '@router/*': ['src/router/*'],
} })

const { guideCategories, guideEntries, getGuideContext, getLegacyGuidePath, normalizeGuidePath } = require('../apps/frontend/src/pages/guide/catalog.ts')
const guideRoute = require('../apps/frontend/src/router/page/Guide.tsx').default
const { allRoutes } = require('../apps/frontend/src/router/index.tsx')
const { flattenRouteTree } = require('../apps/frontend/src/router/utils.ts')

test('具体文档匹配叶子菜单和所属分类，不被父级前缀截获', () => {
  const { category, entry } = getGuideContext('/guide/data-analysis/event')
  assert.equal(category.key, 'data-analysis')
  assert.equal(entry.key, 'event')
  assert.equal(entry.label, '事件分析')
})

test('每篇文档在规范路径、尾斜线及自动生成的 html 别名下选中同一条目', () => {
  for (const category of guideCategories) {
    for (const entry of category.items) {
      for (const path of [entry.path, `${entry.path}/`, `${entry.path}.html`]) {
        assert.equal(getGuideContext(path).entry.key, entry.key)
        assert.equal(getGuideContext(path).category.key, category.key)
      }
    }
  }
})

test('说明首页别名被识别为首页，未知路径不会误选条目', () => {
  for (const path of ['/guide', '/guide/', '/guide.html']) assert.equal(normalizeGuidePath(path), '/guide')
  for (const path of ['/guide', '/guide/data-analysis', '/guide/data-analysis/event/unknown', '/guide/unknown']) {
    assert.equal(getGuideContext(path).entry, undefined)
  }
})

test('目录条目的菜单 key 和路径唯一，分类 key 与条目 key 互不冲突，包含之前缺失的功能', () => {
  assert.equal(new Set(guideEntries.map(entry => entry.key)).size, guideEntries.length)
  assert.equal(new Set(guideEntries.map(entry => entry.path)).size, guideEntries.length)
  const entryKeys = new Set(guideEntries.map(entry => entry.key))
  const categoryKeys = guideCategories.map(category => category.key)
  assert.equal(new Set(categoryKeys).size, categoryKeys.length)
  for (const categoryKey of categoryKeys) assert.ok(!entryKeys.has(categoryKey), `分类 key ${categoryKey} 与条目 key 冲突`)
  for (const key of ['utm', 'sql', 'meta', 'computing-node', 'homepage', 'dashboard', 'web-sdk', 'point-event', 'point-property', 'utm-manage', 'basic-coding', 'alert', 'user-manage', 'system-manage', 'role-manage', 'general-config', 'audit-log', 'account-center']) {
    assert.ok(entryKeys.has(key), key)
  }
})

test('目录与嵌套说明路由完全对应，没有失效的文档入口', () => {
  const paths = guideRoute.children.map(route => guideRoute.path + route.path).sort()
  assert.deepEqual(guideEntries.map(entry => entry.path).sort(), paths)
})

test('打开功能链接对应真实业务路由（含首页、看板与个人中心），无业务页的指南不显示打开功能', () => {
  const resolved = flattenRouteTree(allRoutes)
  const appPaths = new Set(resolved.filter(item => item.route.component && item.fullPath).map(item => item.fullPath))
  for (const entry of guideEntries) {
    if (!entry.appPath) {
      assert.equal(entry.key, 'web-sdk')
      continue
    }
    assert.ok(!entry.appPath.startsWith('/guide'), `appPath 不应指向说明页自身：${entry.appPath}`)
    assert.ok(appPaths.has(entry.appPath), entry.appPath)
  }
  assert.equal(getGuideContext('/guide/data-analysis/user-path').entry.appPath, '/data-analysis/userPath')
  assert.equal(getGuideContext('/guide/system-data/computing-node').entry.appPath, '/system-data/computingNode')
  assert.equal(getGuideContext('/guide/user-analysis/portrait').entry.appPath, '/user-analysis/portrait')
  assert.equal(getGuideContext('/guide/user-analysis/property').entry.appPath, '/user-analysis/property')
  assert.equal(getGuideContext('/guide/overview/home').entry.appPath, '/')
  assert.equal(getGuideContext('/guide/overview/dashboard').entry.appPath, '/dashboard')
  assert.equal(getGuideContext('/guide/system-config/account').entry.appPath, '/account')
  assert.equal(getGuideContext('/guide/sdk/web').entry.appPath, undefined)
})

test('所有未隐藏的左侧主菜单页面都恰好对应一篇说明，appPath 全局唯一', () => {
  const resolved = flattenRouteTree(allRoutes)
  const visibleMenuPages = resolved.filter(item =>
    item.route.component
    && item.fullPath
    && !item.route.meta?.isHidden
    && !item.ancestorKeys.includes('guide'))
  assert.ok(visibleMenuPages.length >= 29, `可见菜单页数量异常：${visibleMenuPages.length}`)
  for (const page of visibleMenuPages) {
    const matches = guideEntries.filter(entry => entry.appPath === page.fullPath)
    assert.equal(matches.length, 1, `菜单页面 ${page.fullPath} 应有且仅有一篇对应说明，实际 ${matches.length}`)
  }
  const appPathList = guideEntries.filter(entry => entry.appPath).map(entry => entry.appPath)
  assert.equal(new Set(appPathList).size, appPathList.length, 'appPath 不应被多篇指南重复占用')
})

test('属性分析说明已登记目录与路由，属性分析页头提供说明入口', () => {
  const context = getGuideContext('/guide/user-analysis/property')
  assert.equal(context.category.key, 'user-analysis')
  assert.equal(context.entry.key, 'user-property')
  assert.equal(getLegacyGuidePath('user-property'), '/guide/user-analysis/property')
  const propertyPageSource = readFileSync(resolve(__dirname, '../apps/frontend/src/pages/user-analysis/property/index.tsx'), 'utf8')
  assert.ok(propertyPageSource.includes('guidePath="/guide/user-analysis/property"'))
})

test('业务页面说明入口接线检查（PageHeader guidePath 与个人中心链接）', () => {
  const pageHeaderWiring = {
    'src/pages/homepage/index.tsx': '/guide/overview/home',
    'src/pages/dashboard/index.tsx': '/guide/overview/dashboard',
    'src/pages/point-manage/event/index.tsx': '/guide/point-manage/event',
    'src/pages/point-manage/property/index.tsx': '/guide/point-manage/property',
    'src/pages/point-manage/spm/index.tsx': '/guide/point-manage/spm',
    'src/pages/point-manage/scm/index.tsx': '/guide/point-manage/scm',
    'src/pages/point-manage/utm/index.tsx': '/guide/point-manage/utm',
    'src/pages/point-manage/basic-coding/index.tsx': '/guide/point-manage/basic-coding',
    'src/pages/system-data/alert/index.tsx': '/guide/system-data/alert',
    'src/pages/system-data/meta/index.tsx': '/guide/system-data/meta',
    'src/pages/system-data/computing-node/index.tsx': '/guide/system-data/computing-node',
    'src/pages/system-config/user/index.tsx': '/guide/system-config/user',
    'src/pages/system-config/system/index.tsx': '/guide/system-config/system',
    'src/pages/system-config/role/index.tsx': '/guide/system-config/role',
    'src/pages/system-config/general/index.tsx': '/guide/system-config/general',
    'src/pages/system-config/audit-log/index.tsx': '/guide/system-config/audit-log',
    'src/pages/system-config/permission-list/index.tsx': '/guide/system-config/role',
  }
  const frontendRoot = resolve(__dirname, '../apps/frontend')
  for (const [relativePath, expectedGuide] of Object.entries(pageHeaderWiring)) {
    const source = readFileSync(resolve(frontendRoot, relativePath), 'utf8')
    assert.ok(source.includes(`guidePath="${expectedGuide}"`), `${relativePath} 应传入 guidePath=${expectedGuide}`)
  }
  const accountSource = readFileSync(resolve(frontendRoot, 'src/pages/account/account-center/index.tsx'), 'utf8')
  assert.ok(accountSource.includes("navigate('/guide/system-config/account')"))
  const pageHeaderSource = readFileSync(resolve(frontendRoot, 'src/components/PageHeader/index.tsx'), 'utf8')
  assert.ok(pageHeaderSource.includes('guidePath?: string'))
})

test('旧说明地址映射到统一文档，未知 key 留给未找到页面处理', () => {
  assert.equal(getLegacyGuidePath('system-overview'), '/guide/system-data/overview')
  assert.equal(getLegacyGuidePath('system-analysis'), '/guide/system-data/analysis')
  for (const entry of guideEntries) assert.equal(getLegacyGuidePath(entry.key), entry.path)
  assert.equal(getLegacyGuidePath('unknown'), undefined)
  assert.equal(getLegacyGuidePath(), undefined)
})
