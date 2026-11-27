import type { IRouteItem } from "./type"
import React, { lazy } from "react"
import { Home } from "@icon-park/react"
import routePages from "./page"
import { buildPageAliases, flattenRouteTree, IResolvedRoute } from "./utils"

const homepageRoutes: IRouteItem = {
  path: '/',
  name: '首页',
  key: 'homepage',
  alias: ['/home', '/homepage', '/index'],
  component: lazy(() => import('@pages/homepage/index')),
  meta: {
    icon: <Home theme="outline" size="16" fill="currentColor" />,
  },
}

export const allRoutes = [
  homepageRoutes,
  ...routePages,
]

const resolvedRoutes = flattenRouteTree(allRoutes)

export const allRouteDetailsWithAliasMap = resolvedRoutes.reduce((map, resolved) => {
  if (resolved.fullPath) map.set(resolved.fullPath, resolved)
  resolved.fullAliases.forEach(alias => map.set(alias, resolved))
  return map
}, new Map<string, IResolvedRoute>())

export const allRoutesWithAliasMap: Map<string, IRouteItem> = new Map(
  Array.from(allRouteDetailsWithAliasMap.entries(), ([path, resolved]) => [path, resolved.route]),
)

export const allRoutesMap: Map<string, IRouteItem> = resolvedRoutes.reduce((map, resolved) => {
  if (resolved.fullPath) map.set(resolved.fullPath, resolved.route)
  return map
}, new Map<string, IRouteItem>())

export const flatRoutes: Map<string, IRouteItem> = resolvedRoutes.reduce((map, resolved) => {
  if (resolved.route.component && resolved.fullPath) map.set(resolved.fullPath, resolved.route)
  return map
}, new Map<string, IRouteItem>())

export const routes: IRouteItem[] = resolvedRoutes
  .filter(resolved => resolved.route.component && resolved.fullPath)
  .map(resolved => ({
    ...resolved.route,
    path: resolved.fullPath,
    alias: buildPageAliases(resolved.fullPath, resolved.fullAliases),
  }))

export { joinRoutePath } from "./utils"
