import type { IRouteItem } from './type'

export type RoutePath = `/${string}`

export interface IResolvedRoute {
  route: IRouteItem
  fullPath?: RoutePath
  fullAliases: RoutePath[]
  ancestorKeys: string[]
}

export function joinRoutePath(parentPath = '', routePath?: RoutePath): RoutePath | undefined {
  if (!routePath) return (parentPath || undefined) as RoutePath | undefined
  return `${parentPath}${routePath}` as RoutePath
}

export function flattenRouteTree(
  routes: IRouteItem[],
  parentPath = '',
  ancestorKeys: string[] = [],
): IResolvedRoute[] {
  return routes.flatMap(route => {
    const fullPath = joinRoutePath(parentPath, route.path)
    const fullAliases = (route.alias || [])
      .map(alias => joinRoutePath(parentPath, alias))
      .filter(alias => alias !== undefined)
    const current: IResolvedRoute = {
      route,
      fullPath,
      fullAliases,
      ancestorKeys,
    }
    const children = flattenRouteTree(
      route.children || [],
      fullPath || '',
      [...ancestorKeys, route.key],
    )
    return [current, ...children]
  })
}

export function buildPageAliases(fullPath: RoutePath | undefined, fullAliases: RoutePath[]): RoutePath[] {
  const aliases = [...fullAliases]
  fullAliases.forEach(alias => {
    if (alias !== '/') aliases.push(`${alias}.html` as RoutePath)
  })
  if (fullPath && fullPath !== '/') aliases.push(`${fullPath}.html` as RoutePath)
  return Array.from(new Set(aliases))
}
