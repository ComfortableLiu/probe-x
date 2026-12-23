import { BusinessException } from '@probe-x/shared-utils/src/lib/backend-common'
import type { IUser } from '@probe-x/shared-types/src'

export const PORTRAIT_CH_SETTINGS = {
  output_format_json_quote_64bit_integers: 1,
  output_format_json_quote_64bit_floats: 1,
  max_execution_time: 60,
} as const

export function canViewOwnedResource(
  resource: { scope?: string; creatorId?: number },
  user: IUser,
  isAdmin: boolean,
): boolean {
  if (isAdmin) return true
  if (!resource) return false
  if (resource.scope === 'PUBLIC') return true
  const userId = user?.userId
  if (userId === undefined || userId === null) return false
  return resource.creatorId !== undefined && resource.creatorId !== null && resource.creatorId === userId
}

export function canEditOwnedResource(
  resource: { creatorId?: number },
  user: IUser,
  isAdmin: boolean,
): boolean {
  if (isAdmin) return true
  if (!resource) return false
  const userId = user?.userId
  return userId !== undefined && userId !== null && resource.creatorId === userId
}

export function normalizePage(
  page?: number,
  pageSize?: number,
  maxPageSize = 100,
): { page: number; pageSize: number } {
  const p = typeof page === 'number' && Number.isInteger(page) && page >= 1 ? page : 1
  let ps = typeof pageSize === 'number' && Number.isInteger(pageSize) && pageSize >= 1 ? pageSize : 20
  if (ps > maxPageSize) ps = maxPageSize
  return { page: p, pageSize: ps }
}

export function validateNameAndScope(
  name: unknown,
  scope?: unknown,
): { name: string; scope: 'PERSONAL' | 'PUBLIC' } {
  if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 200) {
    throw new BusinessException('名称不能为空且不能超过200字')
  }
  const resolvedScope = scope === undefined ? 'PERSONAL' : scope
  if (resolvedScope !== 'PERSONAL' && resolvedScope !== 'PUBLIC') {
    throw new BusinessException('无效的可见范围')
  }
  return { name: name.trim(), scope: resolvedScope }
}

export function validateListScope(scope: unknown): 'ALL' | 'PERSONAL' | 'PUBLIC' {
  if (scope === undefined) return 'ALL'
  if (scope === 'ALL' || scope === 'PERSONAL' || scope === 'PUBLIC') return scope
  throw new BusinessException('无效的可见范围')
}

export function validateDescription(description: unknown): string | null | undefined {
  if (description === undefined) return undefined
  if (description === null) return null
  if (typeof description !== 'string' || description.length > 500) {
    throw new BusinessException('描述必须是长度不超过500字的字符串')
  }
  return description.trim() ? description.trim() : null
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  return String(err ?? '未知错误')
}

export function toBusinessError(err: unknown): BusinessException {
  if (err instanceof BusinessException) return err
  return new BusinessException(errorMessage(err))
}

export function toArray<T>(v: T[] | T | null | undefined): T[] {
  if (v === null || v === undefined) return []
  return Array.isArray(v) ? v : [v]
}
