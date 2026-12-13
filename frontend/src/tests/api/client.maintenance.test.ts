import { beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'

import { api, apiClient } from '@/api/client'
import { enterMaintenance } from '@/app/maintenance'
import { server } from '@tests/support/server'

vi.mock('@/app/maintenance', () => ({
  enterMaintenance: vi.fn(),
}))

describe('API maintenance handling', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('detects an explicitly marked maintenance response', async () => {
    server.use(
      http.get('*/api/v1/menus', () =>
        HttpResponse.json(
          { code: 'MAINTENANCE_MODE' },
          {
            status: 503,
            headers: {
              'X-Foodesk-Maintenance': '1',
            },
          },
        ),
      ),
    )

    await expect(api('/menus')).rejects.toMatchObject({
      status: 503,
    })

    expect(enterMaintenance).toHaveBeenCalledTimes(1)
  })

  it('does not treat an ordinary 503 as maintenance', async () => {
    server.use(
      http.get('*/api/v1/menus', () =>
        HttpResponse.json(
          { detail: 'Service unavailable' },
          { status: 503 },
        ),
      ),
    )

    await expect(api('/menus')).rejects.toMatchObject({
      status: 503,
    })

    expect(enterMaintenance).not.toHaveBeenCalled()
  })

  it('does not treat network failures as maintenance', async () => {
    server.use(
      http.get('*/api/v1/menus', () =>
        HttpResponse.error(),
      ),
    )

    await expect(api('/menus')).rejects.toMatchObject({
      status: 0,
    })

    expect(enterMaintenance).not.toHaveBeenCalled()
  })

  it('preserves successful API responses', async () => {
    server.use(
      http.get('*/api/v1/menus', () =>
        HttpResponse.json(
          { results: [] },
          { status: 200 },
        ),
      ),
    )

    await expect(api('/menus')).resolves.toEqual({
      results: [],
    })

    expect(enterMaintenance).not.toHaveBeenCalled()
  })

  it('does not expose raw maintenance HTML', async () => {
    server.use(
      http.get('*/api/v1/menus', () =>
        new HttpResponse(
          '<!DOCTYPE html><html>Maintenance</html>',
          {
            status: 503,
            headers: {
              'Content-Type': 'text/html',
              'X-Foodesk-Maintenance': '1',
            },
          },
        ),
      ),
    )

    await expect(api('/menus')).rejects.toMatchObject({
      status: 503,
      message: 'سامانه در حال به‌روزرسانی است.',
    })

    expect(enterMaintenance).toHaveBeenCalledTimes(1)
  })

  it('handles maintenance in direct axios requests', async () => {
    server.use(
      http.get('*/api/v1/menus', () =>
        HttpResponse.json(
          { code: 'MAINTENANCE_MODE' },
          {
            status: 503,
            headers: {
              'X-Foodesk-Maintenance': '1',
            },
          },
        ),
      ),
    )

    await expect(
      apiClient.get('/menus'),
    ).rejects.toMatchObject({
      status: 503,
    })

    expect(enterMaintenance).toHaveBeenCalledTimes(1)
  })
})
