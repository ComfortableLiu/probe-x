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
    // 首页与看板说明
    {
      path: '/overview/home',
      name: '首页说明',
      key: 'guide-overview-home',
      component: lazy(() => import('@pages/guide/pages/overview/home/index')),
      meta: { isHidden: true },
    },
    {
      path: '/overview/dashboard',
      name: '看板说明',
      key: 'guide-overview-dashboard',
      component: lazy(() => import('@pages/guide/pages/overview/dashboard/index')),
      meta: { isHidden: true },
    },
    // SDK 埋点说明
    {
      path: '/sdk/web',
      name: 'Web SDK 埋点指南',
      key: 'guide-sdk-web',
      component: lazy(() => import('@pages/guide/pages/sdk/web/index')),
      meta: { isHidden: true },
    },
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
    {
      path: '/system-data/alert',
      name: '告警管理说明',
      key: 'guide-system-data-alert',
      component: lazy(() => import('@pages/guide/pages/system-data/alert/index')),
      meta: {
        isHidden: true,
      },
    },
    // 用户分析说明
    {
      path: '/user-analysis/property',
      name: '属性分析说明',
      key: 'guide-user-analysis-property',
      component: lazy(() => import('@pages/guide/pages/user-analysis/property/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/user-analysis/portrait',
      name: '用户群画像分析说明',
      key: 'guide-user-analysis-portrait',
      component: lazy(() => import('@pages/guide/pages/user-analysis/portrait/index')),
      meta: {
        isHidden: true,
      },
    },
    // 埋点管理说明
    {
      path: '/point-manage/event',
      name: '事件管理说明',
      key: 'guide-point-manage-event',
      component: lazy(() => import('@pages/guide/pages/point-manage/event/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/point-manage/property',
      name: '属性管理说明',
      key: 'guide-point-manage-property',
      component: lazy(() => import('@pages/guide/pages/point-manage/property/index')),
      meta: {
        isHidden: true,
      },
    },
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
    {
      path: '/point-manage/utm',
      name: 'UTM管理说明',
      key: 'guide-point-manage-utm',
      component: lazy(() => import('@pages/guide/pages/point-manage/utm/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/point-manage/basic-coding',
      name: '基础编码管理说明',
      key: 'guide-point-manage-basic-coding',
      component: lazy(() => import('@pages/guide/pages/point-manage/basic-coding/index')),
      meta: {
        isHidden: true,
      },
    },
    // 系统设置说明
    {
      path: '/system-config/user',
      name: '用户管理说明',
      key: 'guide-system-config-user',
      component: lazy(() => import('@pages/guide/pages/system-config/user/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/system-config/system',
      name: '系统管理说明',
      key: 'guide-system-config-system',
      component: lazy(() => import('@pages/guide/pages/system-config/system/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/system-config/role',
      name: '角色管理说明',
      key: 'guide-system-config-role',
      component: lazy(() => import('@pages/guide/pages/system-config/role/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/system-config/general',
      name: '通用设置说明',
      key: 'guide-system-config-general',
      component: lazy(() => import('@pages/guide/pages/system-config/general/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/system-config/audit-log',
      name: '审计日志说明',
      key: 'guide-system-config-audit-log',
      component: lazy(() => import('@pages/guide/pages/system-config/audit-log/index')),
      meta: {
        isHidden: true,
      },
    },
    {
      path: '/system-config/account',
      name: '个人中心说明',
      key: 'guide-system-config-account',
      component: lazy(() => import('@pages/guide/pages/system-config/account/index')),
      meta: {
        isHidden: true,
      },
    },
  ],
} as IRouteItem
