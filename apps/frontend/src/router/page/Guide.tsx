import type { IRouteItem } from "@router/type"
import React, { lazy } from "react"
import { Help } from "@icon-park/react"

export default {
  name: '系统说明',
  key: 'guide',
  path: '/guide',
  meta: {
    icon: <Help theme="outline" size="16" fill="currentColor" />,
    isHidden: true,
  },
  component: lazy(() => import('@pages/guide/index')),
  children: [
    // 数据分析说明
    {
      path: '/data-analysis/funnel',
      name: '漏斗分析说明',
      key: 'guide-data-analysis-funnel',
      component: lazy(() => import('@pages/guide/pages/data-analysis/funnel/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/data-analysis/retention',
      name: '留存分析说明',
      key: 'guide-data-analysis-retention',
      component: lazy(() => import('@pages/guide/pages/data-analysis/retention/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/data-analysis/ltv',
      name: 'LTV 分析说明',
      key: 'guide-data-analysis-ltv',
      component: lazy(() => import('@pages/guide/pages/data-analysis/ltv/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/data-analysis/event',
      name: '事件分析说明',
      key: 'guide-data-analysis-event',
      component: lazy(() => import('@pages/guide/pages/data-analysis/event/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/data-analysis/user-path',
      name: '用户路径分析说明',
      key: 'guide-data-analysis-user-path',
      component: lazy(() => import('@pages/guide/pages/data-analysis/user-path/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/data-analysis/attribution',
      name: '归因分析说明',
      key: 'guide-data-analysis-attribution',
      component: lazy(() => import('@pages/guide/pages/data-analysis/attribution/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/data-analysis/utm',
      name: 'UTM 分析说明',
      key: 'guide-data-analysis-utm',
      component: lazy(() => import('@pages/guide/pages/data-analysis/utm/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/data-analysis/dashboard-config',
      name: '数据看板设置说明',
      key: 'guide-data-analysis-dashboard-config',
      component: lazy(() => import('@pages/guide/pages/data-analysis/dashboard-config/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/data-analysis/sql',
      name: 'SQL 查询说明',
      key: 'guide-data-analysis-sql',
      component: lazy(() => import('@pages/guide/pages/data-analysis/sql/index')),
      meta: { isHidden: true },
    },
    // 系统数据说明
    {
      path: '/system-data/overview',
      name: '系统数据总览说明',
      key: 'guide-system-data-overview',
      component: lazy(() => import('@pages/guide/pages/system-data/overview/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/system-data/analysis',
      name: '系统数据分析说明',
      key: 'guide-system-data-analysis',
      component: lazy(() => import('@pages/guide/pages/system-data/analysis/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/system-data/meta',
      name: '元数据说明',
      key: 'guide-system-data-meta',
      component: lazy(() => import('@pages/guide/pages/system-data/meta/index')),
      meta: { isHidden: true },
    },
    {
      path: '/system-data/computing-node',
      name: '计算节点说明',
      key: 'guide-system-data-computing-node',
      component: lazy(() => import('@pages/guide/pages/system-data/computing-node/index')),
      meta: { isHidden: true },
    },
    // 点位管理说明
    {
      path: '/point-manage/spm',
      name: 'SPM管理说明',
      key: 'guide-point-manage-spm',
      component: lazy(() => import('@pages/guide/pages/point-manage/spm/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/point-manage/scm',
      name: 'SCM管理说明',
      key: 'guide-point-manage-scm',
      component: lazy(() => import('@pages/guide/pages/point-manage/scm/index')),
      meta: {
        isHidden: true,
      },
    },
  ],
} as IRouteItem
