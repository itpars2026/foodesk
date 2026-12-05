import { http, HttpResponse } from 'msw'

export const handlers = [
  http.get('*/api/v1/menus/holidays', () =>
    HttpResponse.json({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
  ),

  http.get('*/api/v1/reservations/weekly-holidays', () =>
    HttpResponse.json([])
  ),

  http.get('*/api/v1/reservations/wallet-summary', () =>
    HttpResponse.json({
      month: '1405-08',
      spent_toman: 0,
      reservation_count: 0,
    })
  ),

  http.get('*/api/v1/notifications/unread-count', () =>
    HttpResponse.json({ unread_count: 0 })
  ),

  http.get('*/api/v1/menu-categories', () =>
    HttpResponse.json([{ id: 1, name: 'ایرانی', slug: 'iranian', sort_order: 1, is_active: true }])
  ),
  http.get('*/api/v1/auth/session', () =>
    HttpResponse.json({ authenticated: false })
  ),

  http.get('*/api/v1/auth/csrf', () =>
    HttpResponse.json({ csrf_token: 'test-csrf-token' })
  ),

  http.post('*/api/v1/auth/login', () =>
    HttpResponse.json(
      { detail: 'نام کاربری یا رمز عبور اشتباه است.' },
      { status: 401 }
    )
  ),

  http.post('*/api/v1/auth/logout', () =>
    new HttpResponse(null, { status: 204 })
  ),
]
