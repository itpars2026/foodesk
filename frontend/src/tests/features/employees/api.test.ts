import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'

import {
  employeePageCursor,
  resetEmployeePassword,
  searchEmployees,
  updateEmployee,
  updateEmployeeViewerRole,
} from '@/features/employees/api'
import { queryKeys } from '@/app/queryKeys'
import { server } from '@tests/support/server'

const employee = {
  id: 12,
  personnel_number: '1405001',
  first_name: 'Ali',
  last_name: 'Test',
  building_number: '2101',
  department_number: null,
  is_active: true,
  must_change_password: false,
}

const result = {
  ...employee,
  roles: ['Employee'],
  capabilities: {
    can_edit: true,
    can_reset_password: true,
    can_manage_viewer_role: true,
  },
}

describe('employee management API', () => {
  it('encodes Persian search text and uses a page size of 20', async () => {
    const page = { next: null, previous: null, results: [result] }
    server.use(http.get('*/api/v1/employees/search', ({ request }) => {
      const params = new URL(request.url).searchParams
      expect(params.get('q')).toBe('علی رضایی & 12')
      expect(params.get('limit')).toBe('20')
      expect(params.has('cursor')).toBe(false)
      return HttpResponse.json(page)
    }))
    await expect(searchEmployees(' علی رضایی & 12 ')).resolves.toEqual(page)
  })

  it('extracts and encodes an opaque cursor without following the URL', async () => {
    const cursor = employeePageCursor('https://example.invalid/elsewhere?cursor=a%2Bb%3D')
    expect(cursor).toBe('a+b=')
    server.use(http.get('*/api/v1/employees/search', ({ request }) => {
      expect(new URL(request.url).searchParams.get('cursor')).toBe('a+b=')
      return HttpResponse.json({ next: null, previous: null, results: [] })
    }))
    await searchEmployees('Ali', cursor)
  })

  it('supports relative pagination links and the last page', () => {
    expect(employeePageCursor('/api/v1/employees/search?cursor=abc')).toBe('abc')
    expect(employeePageCursor(null)).toBeUndefined()
  })

  it('rejects missing, empty and ambiguous cursors', () => {
    for (const link of ['?q=a', '?cursor=', '?cursor=a&cursor=b']) {
      expect(() => employeePageCursor(link)).toThrow('Invalid employee pagination cursor')
    }
  })

  it('PATCHes employee fields and returns the base employee type', async () => {
    const payload = { first_name: 'Reza', is_active: false }
    server.use(http.patch('*/api/v1/employees/12', async ({ request }) => {
      expect(await request.json()).toEqual(payload)
      return HttpResponse.json({ ...employee, ...payload })
    }))
    await expect(updateEmployee(12, payload)).resolves.toEqual({ ...employee, ...payload })
  })

  it('sends the password reset contract and handles 204', async () => {
    const payload = { new_password: ' temporary value ', confirm_password: ' temporary value ' }
    server.use(http.post('*/api/v1/employees/12/reset-password', async ({ request }) => {
      expect(await request.json()).toEqual(payload)
      return new HttpResponse(null, { status: 204 })
    }))
    await expect(resetEmployeePassword(12, payload)).resolves.toBeUndefined()
  })

  it('sends explicit false when removing Viewer', async () => {
    server.use(http.patch('*/api/v1/employees/12/viewer-role', async ({ request }) => {
      expect(await request.json()).toEqual({ enabled: false })
      return HttpResponse.json({ id: 12, roles: ['Employee'] })
    }))
    await expect(updateEmployeeViewerRole(12, false)).resolves.toEqual({ id: 12, roles: ['Employee'] })
  })

  it('propagates backend validation errors', async () => {
    server.use(http.patch('*/api/v1/employees/12', () =>
      HttpResponse.json({ building_number: ['Invalid building'] }, { status: 400 }),
    ))
    await expect(updateEmployee(12, { building_number: 'invalid' })).rejects.toMatchObject({ status: 400 })
  })

  it('rejects an already aborted request', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(searchEmployees('Ali', undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('uses private search keys scoped by query', () => {
    expect(queryKeys.employees.search('Ali')).toEqual(['private', 'employees', 'search', 'Ali'])
    expect(queryKeys.employees.search('Ali')).not.toEqual(queryKeys.employees.search('Reza'))
  })
})
