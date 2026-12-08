import type { User } from '@/api/types'
import type { Page } from './navigation'
import { canSeeReport, canAccessCatalog } from './permissions'

export function normalizePath(path: string): string {
  return path.replace(/\/+$/, '') || '/'
}

export function pageFromPath(path: string): Page {
  const normalized = normalizePath(path)
  if (normalized === '/history') return 'history'
  if (normalized === '/profile') return 'profile'
  if (normalized === '/management/groups') return 'groups'
  if (normalized === '/reports') return 'report'
  if (normalized === '/catalog' || normalized === '/menus') return 'catalog'
  return 'week'
}

export function routeFor(page: Page): string {
  return {
    week: '/reservations',
    history: '/history',
    report: '/reports',
    catalog: '/catalog',
    profile: '/profile',
    groups: '/management/groups',
  }[page]
}

export function permittedPath(path: string, user: User): string {
  const page = pageFromPath(path)

  if (page === 'groups' && !user.is_superuser) {
    return '/reservations'
  }

  if (page === 'report' && !canSeeReport(user)) {
    return '/reservations'
  }

  if (page === 'catalog' && !canAccessCatalog(user)) {
    return '/reservations'
  }

  return routeFor(page)
}
