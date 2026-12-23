const assert = require('node:assert/strict')
require('ts-node').register({
  transpileOnly: true,
  skipProject: true,
  compilerOptions: { target: 'ES2022', module: 'CommonJS', moduleResolution: 'node', esModuleInterop: true, jsx: 'react' },
})
const {
  flattenRouteTree,
  buildPageAliases,
} = require('../apps/frontend/src/router/utils.ts')

const page = { name: 'page', component: () => null }
const routes = [
  {
    key: 'data-analysis',
    name: '数据分析',
    children: [
      { key: 'data-analysis-event', name: '事件分析', path: '/data-analysis/event', ...page },
    ],
  },
  {
    key: 'user-analysis',
    name: '用户分析',
    children: [
      { key: 'user-analysis-property', name: '属性分析', path: '/user-analysis/property', alias: ['/property-alias'], ...page },
    ],
  },
  {
    key: 'guide',
    name: '系统说明',
    path: '/guide',
    ...page,
    children: [
      { key: 'guide-event', name: '事件分析说明', path: '/data-analysis/event', ...page },
    ],
  },
]

const flattened = flattenRouteTree(routes)
const property = flattened.find(item => item.route.key === 'user-analysis-property')
assert.equal(property.fullPath, '/user-analysis/property')
assert.deepEqual(property.ancestorKeys, ['user-analysis'])
assert.deepEqual(property.fullAliases, ['/property-alias'])

const event = flattened.find(item => item.route.key === 'data-analysis-event')
assert.equal(event.fullPath, '/data-analysis/event')
assert.deepEqual(event.ancestorKeys, ['data-analysis'])

const guide = flattened.find(item => item.route.key === 'guide-event')
assert.equal(guide.fullPath, '/guide/data-analysis/event')
assert.deepEqual(guide.ancestorKeys, ['guide'])

assert.deepEqual(buildPageAliases('/', ['/home', '/homepage']), ['/home', '/homepage', '/home.html', '/homepage.html'])
assert.deepEqual(buildPageAliases('/user-analysis/property', ['/property-alias']), ['/property-alias', '/property-alias.html', '/user-analysis/property.html'])

const hidden = flattenRouteTree([{ key: 'group', name: 'group', children: [] }])
assert.equal(hidden[0].fullPath, undefined)
assert.deepEqual(hidden[0].ancestorKeys, [])

const routePages = require('../apps/frontend/src/router/page/index.ts').default
const topLevelUserAnalysis = routePages.find(item => item.key === 'user-analysis')
assert.ok(topLevelUserAnalysis, '用户分析应注册为一级目录')
assert.equal(topLevelUserAnalysis.path, undefined)

const dataAnalysisRoutes = routePages.find(item => item.key === 'data-analysis')
assert.ok(dataAnalysisRoutes, '数据分析一级目录应保留')
assert.equal(dataAnalysisRoutes.children.some(item => item.key === 'user-analysis'), false, '用户分析不应继续嵌套在数据分析下')

const actualProperty = flattenRouteTree([topLevelUserAnalysis]).find(item => item.route.key === 'user-analysis-property')
assert.ok(actualProperty, '用户分析下应保留属性分析')
assert.equal(actualProperty.fullPath, '/user-analysis/property')
assert.deepEqual(actualProperty.ancestorKeys, ['user-analysis'])

const portraitRoute = flattenRouteTree([topLevelUserAnalysis]).find(item => item.route.key === 'user-analysis-portrait')
assert.ok(portraitRoute, '用户分析下应注册用户群画像分析路由')
assert.equal(topLevelUserAnalysis.path, undefined)
assert.equal(portraitRoute.fullPath, '/user-analysis/portrait')
assert.deepEqual(portraitRoute.ancestorKeys, ['user-analysis'])
assert.ok(
  buildPageAliases(portraitRoute.fullPath, portraitRoute.fullAliases).includes('/user-analysis/portrait.html'),
  '用户群画像路由页面别名应包含 /user-analysis/portrait.html',
)

const actualPropertyStillThere = flattenRouteTree([topLevelUserAnalysis]).find(item => item.route.key === 'user-analysis-property')
assert.ok(actualPropertyStillThere, '用户群画像路由添加后仍应保留属性分析路由')
assert.equal(actualPropertyStillThere.fullPath, '/user-analysis/property')

console.log('递归菜单与路由测试通过')
