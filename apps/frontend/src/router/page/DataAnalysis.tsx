import type { IRouteItem } from "@router/type"
import React, { lazy } from "react"
import { ChartPieOne } from "@icon-park/react"

export default {
  name: '数据分析',
  key: 'data-analysis',
  meta: {
    icon: <ChartPieOne theme="outline" size="16" fill="currentColor" />,
  },
  children: [{
    path: '/data-analysis/event',
    name: '事件分析',
    key: 'data-analysis-event',
    component: lazy(() => import('@pages/data-analysis/event/index')),
  }, {
    path: '/data-analysis/funnel',
    name: '漏斗分析',
    key: 'data-analysis-funnel',
    component: lazy(() => import('@pages/data-analysis/funnel/index')),
  }, {
    path: '/data-analysis/retention',
    name: '留存分析',
    key: 'data-analysis-retention',
    component: lazy(() => import('@pages/data-analysis/retention/index')),
  }, {
    path: '/data-analysis/ltv',
    name: 'LTV 分析',
    key: 'data-analysis-ltv',
    component: lazy(() => import('@pages/data-analysis/ltv/index')),
  }, {
    path: '/data-analysis/userPath',
    name: '用户路径分析',
    key: 'data-analysis-user-path',
    component: lazy(() => import('@pages/data-analysis/user-path/index')),
  }, {
    path: '/data-analysis/attribution',
    name: '归因分析',
    key: 'data-analysis-attribution',
    component: lazy(() => import('@pages/data-analysis/attribution/index')),
  }, {
    path: '/data-analysis/utm',
    name: 'UTM 分析',
    key: 'data-analysis-utm',
    component: lazy(() => import('@pages/data-analysis/utm/index')),
  }, {
    name: '用户分析',
    key: 'user-analysis',
    children: [{
      path: '/user-analysis/property',
      name: '属性分析',
      key: 'user-analysis-property',
      component: lazy(() => import('@pages/user-analysis/property/index')),
    }],
  }, {
    path: '/data-analysis/sql',
    name: 'SQL 查询',
    key: 'data-analysis-sql',
    component: lazy(() => import('@pages/data-analysis/sql/index')),
  }, {
    path: '/data-analysis/dashboardConfig',
    name: '看板设置',
    key: 'data-analysis-dashboard-config',
    component: lazy(() => import('@pages/data-analysis/dashboard-config/index')),
  }, {
    path: '/data-analysis/guide/:pageKey',
    name: '页面说明',
    key: 'data-analysis-guide',
    component: lazy(() => import('@pages/data-analysis/guide/index')),
    meta: {
      isHidden: true,
    },
  }],
} as IRouteItem
