import {
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'

import type { User } from '@/api/types'

import {
  LOGIN_REDIRECT_KEY,
  validDestination,
  saveDestination,
  requestedDestination,
  clearDestination,
} from '@/app/loginDestination'

import {
  normalizePath,
  pageFromPath,
  permittedPath,
  routeFor,
} from '@/app/routePaths'

const employee: User = {
  id: 1,
  username: '1001',
  first_name: '',
  last_name: '',
  is_active: true,
  is_superuser: false,
  must_change_password: false,
  roles: ['Employee'],
  permissions: [],
}

describe('Login destination security', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('accepts only supported internal destinations', () => {
    for (const path of [
      '/reservations',
      '/history',
      '/reports',
      '/catalog',
      '/menus',
      '/profile',
      '/management/groups',
    ]) {
      expect(validDestination(path)).toBe(path)
    }

    console.info('AUTH_DESTINATION_ALLOWLIST=SUCCESS')
  })

  it('rejects external and protocol-relative redirects', () => {
    for (const path of [
      'https://example.com',
      'http://example.com/history',
      '//example.com',
      '//example.com/history',
      'javascript:alert(1)',
      'data:text/html,test',
      'https://example.com/reservations',
      '/\\example.com',
      '\\\\example.com',
    ]) {
      expect(validDestination(path)).toBeNull()
    }

    console.info('AUTH_EXTERNAL_REDIRECT_BLOCKED=SUCCESS')
  })

  it('rejects unsupported internal routes and encoded variants', () => {
    for (const path of [
      '/',
      '/login',
      '/admin',
      '/unknown',
      '/history?next=https://example.com',
      '/profile#fragment',
      '/history/../admin',
      '/%2Fexample.com',
      '%2Fhistory',
      ' /history',
      '/history ',
      '',
      null,
      undefined,
      123,
      {},
      [],
    ]) {
      expect(validDestination(path)).toBeNull()
    }

    console.info('AUTH_INVALID_DESTINATION_BLOCKED=SUCCESS')
  })

  it('normalizes trailing slashes without accepting external routes', () => {
    expect(normalizePath('/history///')).toBe('/history')
    expect(normalizePath('///')).toBe('/')

    expect(validDestination('/profile/')).toBe('/profile')

    expect(
      validDestination('/management/groups///'),
    ).toBe('/management/groups')

    expect(
      validDestination('//example.com/'),
    ).toBeNull()

    console.info('AUTH_PATH_NORMALIZATION=SUCCESS')
  })

  it('preserves the valid destination when an invalid path is saved', () => {
    saveDestination('/history')

    saveDestination('https://example.com')
    saveDestination('/admin')
    saveDestination('/login')

    expect(
      sessionStorage.getItem(LOGIN_REDIRECT_KEY),
    ).toBe('/history')

    console.info('AUTH_STORED_DESTINATION_PROTECTED=SUCCESS')
  })

  it('prefers a valid stored destination over a fallback', () => {
    saveDestination('/profile')

    expect(
      requestedDestination('/history'),
    ).toBe('/profile')

    console.info('AUTH_DESTINATION_PRECEDENCE=SUCCESS')
  })

  it('rejects a manipulated stored destination and uses a safe fallback', () => {
    sessionStorage.setItem(
      LOGIN_REDIRECT_KEY,
      '//example.com',
    )

    expect(
      requestedDestination('/history'),
    ).toBe('/history')

    expect(
      requestedDestination('https://example.com'),
    ).toBe('/reservations')

    console.info('AUTH_TAMPERED_STORAGE_REJECTED=SUCCESS')
  })

  it('clears the stored destination after authentication', () => {
    saveDestination('/history')

    clearDestination()

    expect(
      sessionStorage.getItem(LOGIN_REDIRECT_KEY),
    ).toBeNull()

    expect(
      requestedDestination('/profile'),
    ).toBe('/profile')

    console.info('AUTH_DESTINATION_CLEANUP=SUCCESS')
  })
})

describe('Permission-based route resolution', () => {
  it('preserves the canonical route mapping', () => {
    expect(routeFor('week')).toBe('/reservations')
    expect(routeFor('history')).toBe('/history')
    expect(routeFor('report')).toBe('/reports')
    expect(routeFor('catalog')).toBe('/catalog')
    expect(routeFor('profile')).toBe('/profile')
    expect(routeFor('groups')).toBe('/management/groups')

    expect(pageFromPath('/menus')).toBe('catalog')
    expect(pageFromPath('/catalog')).toBe('catalog')
    expect(pageFromPath('/history/')).toBe('history')
    expect(pageFromPath('/unknown')).toBe('week')

    console.info('AUTH_CANONICAL_ROUTE_MAPPING=SUCCESS')
  })

  it('blocks restricted destinations for ordinary employees', () => {
    for (const path of [
      '/catalog',
      '/menus',
      '/reports',
      '/management/groups',
    ]) {
      expect(
        permittedPath(path, employee),
      ).toBe('/reservations')
    }

    expect(
      permittedPath('/history', employee),
    ).toBe('/history')

    expect(
      permittedPath('/profile', employee),
    ).toBe('/profile')

    console.info('AUTH_EMPLOYEE_ROUTE_GUARD=SUCCESS')
  })

  it('allows only permitted report and catalog routes', () => {
    const viewer: User = {
      ...employee,
      roles: ['Viewer'],
      permissions: ['food.view_management_reports'],
    }

    const manager: User = {
      ...employee,
      roles: ['hrFood'],
      permissions: ['food.add_food'],
    }

    expect(
      permittedPath('/reports', viewer),
    ).toBe('/reports')

    expect(
      permittedPath('/catalog', viewer),
    ).toBe('/reservations')

    expect(
      permittedPath('/menus', manager),
    ).toBe('/catalog')

    expect(
      permittedPath('/reports', manager),
    ).toBe('/reservations')

    expect(
      permittedPath('/management/groups', manager),
    ).toBe('/reservations')

    console.info('AUTH_PERMISSION_ROUTE_ISOLATION=SUCCESS')
  })

  it('requires superuser status for group management', () => {
    const custom: User = {
      ...employee,
      roles: ['FoodOperator'],
      permissions: [
        'food.add_food',
        'food.view_management_reports',
        'core.change_customuser',
      ],
    }

    expect(
      permittedPath('/management/groups', custom),
    ).toBe('/reservations')

    expect(
      permittedPath('/management/groups', {
        ...employee,
        is_superuser: true,
      }),
    ).toBe('/management/groups')

    console.info('AUTH_GROUP_ROUTE_SUPERUSER_ONLY=SUCCESS')
  })

  it('falls back safely when resolving external destinations', () => {
    for (const path of [
      'https://example.com',
      '//example.com',
      '/admin',
      '/unknown',
    ]) {
      expect(
        permittedPath(path, employee),
      ).toBe('/reservations')
    }

    console.info('AUTH_ROUTE_SAFE_FALLBACK=SUCCESS')
  })
})
