const assert = require('node:assert/strict')
require('ts-node').register({
  transpileOnly: true,
  skipProject: true,
  compilerOptions: { target: 'ES2022', module: 'CommonJS', moduleResolution: 'node', esModuleInterop: true },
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
      {
        key: 'user-analysis',
        name: '用户分析',
        children: [
          { key: 'user-analysis-property', name: '属性分析', path: '/user-analysis/property', alias: ['/property-alias'], ...page },
        ],
      },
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
assert.deepEqual(property.ancestorKeys, ['data-analysis', 'user-analysis'])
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

console.log('递归菜单与路由测试通过')
