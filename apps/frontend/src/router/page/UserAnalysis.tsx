import type { IRouteItem } from "@router/type"
import React, { lazy } from "react"
import { User } from "@icon-park/react"

export default {
  name: '用户分析',
  key: 'user-analysis',
  meta: {
    icon: <User theme="outline" size="16" fill="currentColor" />,
  },
  children: [
    {
      path: '/user-analysis/property',
      name: '属性分析',
      key: 'user-analysis-property',
      component: lazy(() => import('@pages/user-analysis/property/index')),
    },
    {
      path: '/user-analysis/portrait',
      name: '用户群画像分析',
      key: 'user-analysis-portrait',
      component: lazy(() => import('@pages/user-analysis/portrait')),
    },
  ],
} as IRouteItem
