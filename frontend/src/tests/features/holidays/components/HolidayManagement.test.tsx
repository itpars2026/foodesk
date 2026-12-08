import { renderWithQueryClient } from '@tests/support/queryClient'
import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'

import HolidayManagement from '@/features/holidays/components/HolidayManagement'
import { server } from '@tests/support/server'
import { addDays, dateToIso } from '@/utils/date'

const tomorrow = () => dateToIso(addDays(new Date(), 1))

const holidayPage = (
  results: unknown[],
  count = results.length,
  next: string | null = null,
  previous: string | null = null,
) => HttpResponse.json({
  count,
  next,
  previous,
  results,
})

describe('HolidayManagement', () => {
  it('previews affected reservations without creating a holiday', async () => {
    const user = userEvent.setup()
    let postCount = 0

    server.use(
      http.get('*/api/v1/menus/holidays/preview', ({ request }) => {
        const date = new URL(request.url).searchParams.get('date')
        return HttpResponse.json({
          date,
          is_holiday: false,
          reservation_count: 200,
          affected_users: 195,
          total_toman: 29000000,
        })
      }),
      http.post('*/api/v1/menus/holidays', () => {
        postCount += 1
        return HttpResponse.json({}, { status: 201 })
      }),
    )

    renderWithQueryClient(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))
    await screen.findByText('تعطیلی سازمانی ثبت نشده است.')

    await user.type(
      screen.getByRole('textbox', { name: 'دلیل تعطیلی' }),
      'تعطیلی اضطراری',
    )

    await user.click(
      screen.getByRole('button', { name: 'بررسی رزروهای تحت تأثیر' }),
    )

    expect(await screen.findByText('تأیید نهایی تعطیلی')).toBeInTheDocument()
    expect(screen.getByText('۲۰۰')).toBeInTheDocument()
    expect(screen.getByText('۱۹۵')).toBeInTheDocument()
    expect(screen.getByText(/۲۹٬۰۰۰٬۰۰۰ تومان/)).toBeInTheDocument()
    expect(postCount).toBe(0)
  })

  it('keeps mutation success when holiday list refresh fails', async () => {
    const user = userEvent.setup()
    let getCount = 0
    let postCount = 0

    server.use(
      http.get('*/api/v1/menus/holidays', () => {
        getCount += 1
        if (getCount === 1) return holidayPage([])
        return HttpResponse.json(
          { detail: 'Refresh unavailable' },
          { status: 503 },
        )
      }),
      http.get('*/api/v1/menus/holidays/preview', ({ request }) =>
        HttpResponse.json({
          date: new URL(request.url).searchParams.get('date'),
          is_holiday: false,
          reservation_count: 2,
          affected_users: 2,
          total_toman: 200000,
        }),
      ),
      http.post('*/api/v1/menus/holidays', () => {
        postCount += 1
        return HttpResponse.json({ id: 91 }, { status: 201 })
      }),
    )

    renderWithQueryClient(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))
    await screen.findByText('تعطیلی سازمانی ثبت نشده است.')

    await user.type(
      screen.getByRole('textbox', { name: 'دلیل تعطیلی' }),
      'تعطیلی آزمایشی',
    )
    await user.click(
      screen.getByRole('button', { name: 'بررسی رزروهای تحت تأثیر' }),
    )
    await screen.findByText('تأیید نهایی تعطیلی')

    await user.click(
      screen.getByRole('button', { name: 'تأیید و ثبت تعطیلی' }),
    )

    expect(
      await screen.findByText(
        'تعطیلی ثبت شد. رزروهای فعال این تاریخ لغو شدند.',
      ),
    ).toBeInTheDocument()

    expect(
      await screen.findByText(/عملیات با موفقیت انجام شد، اما تازه‌سازی فهرست/),
    ).toBeInTheDocument()

    expect(postCount).toBe(1)
    expect(getCount).toBe(2)
  })

  it('creates a holiday only after explicit confirmation', async () => {
    const user = userEvent.setup()
    const requests: Array<{ date: string; description: string }> = []

    server.use(
      http.get('*/api/v1/menus/holidays/preview', ({ request }) =>
        HttpResponse.json({
          date: new URL(request.url).searchParams.get('date'),
          is_holiday: false,
          reservation_count: 2,
          affected_users: 2,
          total_toman: 220000,
        }),
      ),
      http.post('*/api/v1/menus/holidays', async ({ request }) => {
        const body = await request.json() as {
          date: string
          description: string
        }
        requests.push(body)

        return HttpResponse.json({
          id: 12,
          ...body,
        }, { status: 201 })
      }),
    )

    renderWithQueryClient(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))
    await screen.findByText('تعطیلی سازمانی ثبت نشده است.')

    await user.type(
      screen.getByRole('textbox', { name: 'دلیل تعطیلی' }),
      'تعطیلی اضطراری',
    )

    await user.click(
      screen.getByRole('button', { name: 'بررسی رزروهای تحت تأثیر' }),
    )

    expect(await screen.findByText('تأیید نهایی تعطیلی')).toBeInTheDocument()
    expect(requests).toHaveLength(0)

    await user.click(
      screen.getByRole('button', { name: 'تأیید و ثبت تعطیلی' }),
    )

    await waitFor(() => {
      expect(requests).toHaveLength(1)
    })

    expect(requests[0]).toEqual({
      date: new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Tehran',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date()),
      description: 'تعطیلی اضطراری',
    })

    expect(
      await screen.findByText('تعطیلی ثبت شد. رزروهای فعال این تاریخ لغو شدند.'),
    ).toBeInTheDocument()
  })

  it('shows existing holidays using the Persian calendar', async () => {
    server.use(
      http.get('*/api/v1/menus/holidays', () =>
        holidayPage([{
          id: 22,
          date: '2026-12-02',
          description: 'تعطیلی آزمایشی',
        }]),
      ),
    )

    renderWithQueryClient(<HolidayManagement />)

    const user = userEvent.setup()
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))

    expect(await screen.findByText('تعطیلی آزمایشی')).toBeInTheDocument()
    expect(
      screen.getByText(/۱۴۰۵.*آذر.*۱۱/)
    ).toBeInTheDocument()
  })
  it('displays the holiday creator and handles legacy records', async () => {
    server.use(
      http.get('*/api/v1/menus/holidays', () =>
        holidayPage([
          {
            id: 31,
            date: '2026-12-02',
            description: 'تعطیلی با ثبت‌کننده',
            created_by: {
              id: 8,
              username: '12345',
              full_name: 'علی رضایی',
            },
          },
          {
            id: 32,
            date: '2026-12-03',
            description: 'تعطیلی قدیمی',
            created_by: null,
          },
        ]),
      ),
    )

    renderWithQueryClient(<HolidayManagement />)

    const user = userEvent.setup()
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))

    expect(await screen.findByText('تعطیلی با ثبت‌کننده')).toBeInTheDocument()
    const header = screen.getByText('تعطیلی با ثبت‌کننده')
    const card = header.closest('details')

    expect(card).not.toBeNull()
    expect(card).not.toHaveAttribute('open')

    await user.click(header)

    expect(card).toHaveAttribute('open')
    expect(screen.getByText('علی رضایی')).toBeInTheDocument()
    expect(screen.getByText('کد پرسنلی: 12345')).toBeInTheDocument()

    await user.click(header)

    expect(card).not.toHaveAttribute('open')

    const legacyHeader = screen.getByText('تعطیلی قدیمی')
    const legacyCard = legacyHeader.closest('details')

    expect(legacyCard).not.toBeNull()
    expect(legacyCard).not.toHaveAttribute('open')

    await user.click(legacyHeader)

    expect(legacyCard).toHaveAttribute('open')
    expect(screen.getByText('ثبت‌کننده نامشخص')).toBeInTheDocument()
  })

  it('ignores a stale holiday list response after refresh', async () => {
    const user = userEvent.setup()
    let requestCount = 0
    let releaseOldResponse: ((response: Response) => void) | undefined
    let markStarted: (() => void) | undefined

    const initialRequestStarted = new Promise<void>((resolve) => {
      markStarted = resolve
    })

    server.use(
      http.get('*/api/v1/menus/holidays', () => {
        requestCount += 1

        if (requestCount === 1) {
          markStarted?.()
          return new Promise<Response>((resolve) => {
            releaseOldResponse = resolve
          })
        }

        return holidayPage([{
          id: 101,
          date: '2026-11-25',
          description: 'فهرست جدید',
          is_active: true,
          created_by: null,
          cancelled_by: null,
          cancelled_at: null,
        }])
      }),
    )

    renderWithQueryClient(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))
    await initialRequestStarted

    await user.click(screen.getByRole('button', {
      name: 'تازه‌سازی تعطیلی‌ها',
    }))

    expect(await screen.findByText('فهرست جدید')).toBeInTheDocument()

    releaseOldResponse?.(holidayPage([{
      id: 102,
      date: '2026-11-24',
      description: 'فهرست قدیمی',
      is_active: true,
      created_by: null,
      cancelled_by: null,
      cancelled_at: null,
    }]))

    await waitFor(() => {
      expect(screen.queryByText('در حال دریافت اطلاعات...')).not.toBeInTheDocument()
    })

    expect(requestCount).toBe(2)
    expect(screen.getByText('فهرست جدید')).toBeInTheDocument()
    expect(screen.queryByText('فهرست قدیمی')).not.toBeInTheDocument()
  })

  it('ignores a stale preview after the selected date changes', async () => {
    const user = userEvent.setup()
    let resolvePreview: ((response: Response) => void) | undefined
    let previewStarted: (() => void) | undefined
    const started = new Promise<void>((resolve) => {
      previewStarted = resolve
    })

    server.use(
      http.get('*/api/v1/menus/holidays/preview', () => {
        previewStarted?.()
        return new Promise<Response>((resolve) => {
          resolvePreview = resolve
        })
      }),
    )

    renderWithQueryClient(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))
    await screen.findByText('تعطیلی سازمانی ثبت نشده است.')

    await user.type(
      screen.getByRole('textbox', { name: 'دلیل تعطیلی' }),
      'تعطیلی اضطراری',
    )

    await user.click(
      screen.getByRole('button', { name: 'بررسی رزروهای تحت تأثیر' }),
    )

    await started

    const dateButton = screen.getByRole('button', {
      name: /۱۴۰۵/,
    })

    await user.click(dateButton)

    const dateOptions = screen.getAllByRole('button').filter(
      (button) => button.textContent?.includes('۱۲'),
    )
    expect(dateOptions.length).toBeGreaterThan(0)

    // Close the picker by choosing a different day.
    await user.click(dateOptions[0])

    resolvePreview?.(
      HttpResponse.json({
        date: tomorrow(),
        is_holiday: false,
        reservation_count: 200,
        affected_users: 195,
        total_toman: 29000000,
      }),
    )

    await waitFor(() => {
      expect(screen.queryByText('تأیید نهایی تعطیلی')).not.toBeInTheDocument()
    })
  })

  it('restores a past holiday only after confirmation', async () => {
    const user = userEvent.setup()
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())

    const past = new Date(`${today}T12:00:00Z`)
    past.setUTCDate(past.getUTCDate() - 1)
    const pastDate = past.toISOString().slice(0, 10)

    let cancelCount = 0
    let previewCount = 0
    let active = true

    server.use(
      http.get('*/api/v1/menus/holidays', () =>
        holidayPage([{
          id: 71,
          date: pastDate,
          description: 'تعطیلی قابل لغو',
          is_active: active,
          created_by: null,
          cancelled_by: null,
          cancelled_at: null,
        }]),
      ),
      http.get('*/api/v1/menus/holidays/71/cancel-preview', () => {
        previewCount += 1
        return HttpResponse.json({
          id: 71,
          date: pastDate,
          reservation_count: 2,
          affected_users: 2,
          total_toman: 250000,
        })
      }),
      http.post('*/api/v1/menus/holidays/71/cancel', () => {
        cancelCount += 1
        active = false
        return HttpResponse.json({
          id: 71,
          is_active: false,
          restored_count: 2,
        })
      }),
    )

    renderWithQueryClient(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))
    await screen.findByText('تعطیلی قابل لغو')

    await user.click(screen.getByRole('button', {
      name: 'لغو تعطیلی',
    }))

    expect(await screen.findByRole('button', {
      name: 'تأیید لغو تعطیلی',
    })).toBeInTheDocument()

    expect(screen.getByText(/۲۵۰٬۰۰۰ تومان/)).toBeInTheDocument()
    expect(previewCount).toBe(1)
    expect(cancelCount).toBe(0)

    await user.click(screen.getByRole('button', {
      name: 'تأیید لغو تعطیلی',
    }))

    await waitFor(() => {
      expect(cancelCount).toBe(1)
    })

    expect(await screen.findByText('لغوشده', { selector: 'span.rounded-full' })).toBeInTheDocument()
  })

  it('does not offer cancellation for today or revoked holidays', async () => {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())

    const past = new Date(`${today}T12:00:00Z`)
    past.setUTCDate(past.getUTCDate() - 1)

    server.use(
      http.get('*/api/v1/menus/holidays', () =>
        holidayPage([
          {
            id: 81,
            date: today,
            description: 'تعطیلی امروز',
            is_active: true,
            created_by: null,
            cancelled_by: null,
            cancelled_at: null,
          },
          {
            id: 82,
            date: past.toISOString().slice(0, 10),
            description: 'تعطیلی لغوشده قبلی',
            is_active: false,
            created_by: null,
            cancelled_by: {
              id: 3,
              username: '12345',
              full_name: 'مدیر تغذیه',
            },
            cancelled_at: `${today}T08:00:00Z`,
          },
        ]),
      ),
    )

    renderWithQueryClient(<HolidayManagement />)
    await userEvent.setup().click(
      screen.getByText('مدیریت تعطیلی‌های سازمانی'),
    )

    await screen.findByText('تعطیلی لغوشده قبلی')

    await userEvent.setup().click(
      screen.getByText('تعطیلی لغوشده قبلی'),
    )

    expect(screen.queryByRole('button', {
      name: 'لغو تعطیلی',
    })).not.toBeInTheDocument()

    expect(screen.getByText('لغوکننده: مدیر تغذیه')).toBeInTheDocument()
    expect(screen.getByText('لغوشده', { selector: 'span.rounded-full' })).toBeInTheDocument()
  })


  it('allows recreating a revoked holiday but blocks active duplicates', async () => {
    const user = userEvent.setup()
    const today = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())

    const revoked = {
      id: 501,
      date: today,
      description: 'سابقه تعطیلی لغوشده',
      is_active: false,
      created_by: null,
      cancelled_by: null,
      cancelled_at: null,
    }

    const active = {
      ...revoked,
      id: 502,
      description: 'تعطیلی ثبت مجدد',
      is_active: true,
    }

    let created = false
    let postCount = 0

    server.use(
      http.get('*/api/v1/menus/holidays', () =>
        holidayPage(
          created ? [revoked, active] : [revoked],
        ),
      ),
      http.get('*/api/v1/menus/holidays/preview', ({ request }) =>
        HttpResponse.json({
          date: new URL(request.url).searchParams.get('date'),
          is_holiday: created,
          reservation_count: 2,
          affected_users: 2,
          total_toman: 290000,
        }),
      ),
      http.post('*/api/v1/menus/holidays', async ({ request }) => {
        const payload = await request.json() as {
          date: string
          description: string
        }

        expect(payload.date).toBe(today)
        expect(payload.description).toBe('تعطیلی ثبت مجدد')

        postCount += 1
        created = true

        return HttpResponse.json(active, { status: 201 })
      }),
    )

    renderWithQueryClient(<HolidayManagement />)

    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))

    expect(await screen.findByText(
      'سابقه تعطیلی لغوشده',
    )).toBeInTheDocument()

    await user.type(
      screen.getByRole('textbox', { name: 'دلیل تعطیلی' }),
      'تعطیلی ثبت مجدد',
    )

    const previewButton = screen.getByRole('button', {
      name: 'بررسی رزروهای تحت تأثیر',
    })

    expect(previewButton).toBeEnabled()

    await user.click(previewButton)

    await screen.findByText('تأیید نهایی تعطیلی')

    expect(postCount).toBe(0)

    await user.click(screen.getByRole('button', {
      name: 'تأیید و ثبت تعطیلی',
    }))

    await screen.findByText('فعال', { selector: 'span.rounded-full' })

    expect(postCount).toBe(1)
    expect(screen.getByText('لغوشده', { selector: 'span.rounded-full' })).toBeInTheDocument()

    await user.type(
      screen.getByRole('textbox', { name: 'دلیل تعطیلی' }),
      'تلاش برای ثبت تکراری',
    )

    expect(screen.getByRole('button', {
      name: 'بررسی رزروهای تحت تأثیر',
    })).toBeDisabled()
  })


  it('loads five holidays per page and resets pagination when filtering', async () => {
    const user = userEvent.setup()

    const requests: Array<{
      status: string | null
      page: string | null
    }> = []

    const records = Array.from({ length: 7 }, (_, index) => ({
      id: index + 1,
      date: `2026-11-${String(28 - index).padStart(2, '0')}`,
      description: `Holiday record ${index + 1}`,
      is_active: index % 2 === 0,
      created_by: null,
      cancelled_by: null,
      cancelled_at: null,
    }))

    server.use(
      http.get('*/api/v1/menus/holidays', ({ request }) => {
        const params = new URL(request.url).searchParams

        const status = params.get('status')
        const page = params.get('page')

        requests.push({ status, page })

        const filtered = records.filter((row) =>
          status === 'active'
            ? row.is_active
            : status === 'cancelled'
              ? !row.is_active
              : true,
        )

        const pageNumber = Number(page ?? '1')
        const offset = (pageNumber - 1) * 5

        return holidayPage(
          filtered.slice(offset, offset + 5),
          filtered.length,
          offset + 5 < filtered.length ? 'next' : null,
          pageNumber > 1 ? 'previous' : null,
        )
      }),
    )

    renderWithQueryClient(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))

    await screen.findByText('Holiday record 1')

    expect(requests[0]).toEqual({
      status: 'all',
      page: '1',
    })

    expect(screen.getAllByText(/^Holiday record /)).toHaveLength(5)
    expect(screen.queryByText('Holiday record 6')).not.toBeInTheDocument()

    expect(screen.getByRole('button', {
      name: 'صفحه قبل',
    })).toBeDisabled()

    await user.click(screen.getByRole('button', {
      name: 'صفحه بعد',
    }))

    await screen.findByText('Holiday record 6')

    expect(screen.getAllByText(/^Holiday record /)).toHaveLength(2)

    expect(requests.at(-1)).toEqual({
      status: 'all',
      page: '2',
    })

    expect(screen.getByRole('button', {
      name: 'صفحه بعد',
    })).toBeDisabled()

    await user.click(screen.getByRole('button', {
      name: 'لغوشده',
    }))

    await screen.findByText('Holiday record 2')

    expect(requests.at(-1)).toEqual({
      status: 'cancelled',
      page: '1',
    })

    expect(screen.getAllByText(/^Holiday record /)).toHaveLength(3)
    expect(screen.queryByText('Holiday record 1')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', {
      name: 'فعال',
    }))

    await screen.findByText('Holiday record 1')

    expect(requests.at(-1)).toEqual({
      status: 'active',
      page: '1',
    })

    expect(screen.getAllByText(/^Holiday record /)).toHaveLength(4)
    expect(screen.queryByText('Holiday record 2')).not.toBeInTheDocument()
  })

  it('prevents duplicate creation when the active holiday is outside the current page', async () => {
    const user = userEvent.setup()
    let postCount = 0

    server.use(
      http.get('*/api/v1/menus/holidays', () =>
        holidayPage([], 0),
      ),
      http.get('*/api/v1/menus/holidays/preview', ({ request }) =>
        HttpResponse.json({
          date: new URL(request.url).searchParams.get('date'),
          is_holiday: true,
          reservation_count: 0,
          affected_users: 0,
          total_toman: 0,
        }),
      ),
      http.post('*/api/v1/menus/holidays', () => {
        postCount += 1
        return HttpResponse.json({}, { status: 201 })
      }),
    )

    renderWithQueryClient(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))

    await screen.findByText('تعطیلی سازمانی ثبت نشده است.')

    await user.type(
      screen.getByRole('textbox', { name: 'دلیل تعطیلی' }),
      'تلاش برای ثبت تکراری',
    )

    await user.click(screen.getByRole('button', {
      name: 'بررسی رزروهای تحت تأثیر',
    }))

    expect(await screen.findByText(
      'این تاریخ قبلاً تعطیل اعلام شده است.',
    )).toBeInTheDocument()

    expect(screen.getByRole('button', {
      name: 'تأیید و ثبت تعطیلی',
    })).toBeDisabled()

    expect(postCount).toBe(0)
  })

  it('returns to page one when the current page no longer exists', async () => {
    const user = userEvent.setup()

    let pageRemoved = false

    const records = Array.from({ length: 6 }, (_, index) => ({
      id: index + 1,
      date: '2026-11-25',
      description: `Page recovery record ${index + 1}`,
      is_active: true,
      created_by: null,
      cancelled_by: null,
      cancelled_at: null,
    }))

    server.use(
      http.get('*/api/v1/menus/holidays', ({ request }) => {
        const page = new URL(request.url).searchParams.get('page')

        if (page === '2') {
          if (pageRemoved) {
            return HttpResponse.json(
              { code: 'invalid_page', detail: 'Invalid page.' },
              { status: 404 },
            )
          }

          return holidayPage(records.slice(5), 6, null, 'previous')
        }

        return holidayPage(
          records.slice(0, 5),
          pageRemoved ? 5 : 6,
          pageRemoved ? null : 'next',
        )
      }),
    )

    renderWithQueryClient(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))

    await screen.findByText('Page recovery record 1')

    await user.click(screen.getByRole('button', {
      name: 'صفحه بعد',
    }))

    await screen.findByText('Page recovery record 6')

    pageRemoved = true

    await user.click(screen.getByRole('button', {
      name: 'تازه‌سازی تعطیلی‌ها',
    }))

    await screen.findByText('Page recovery record 1')

    expect(screen.getByRole('button', {
      name: 'صفحه قبل',
    })).toBeDisabled()

    expect(screen.getByRole('button', {
      name: 'صفحه بعد',
    })).toBeDisabled()

    expect(screen.queryByText('Invalid page.')).not.toBeInTheDocument()
  })



  it('recovers pagination after cancelling the last active holiday on page two', async () => {
    const user = userEvent.setup()
    let cancelled = false
    let cancelCount = 0

    const records = Array.from({ length: 6 }, (_, index) => ({
      id: index + 1,
      date: '2025-11-25',
      description: `Cancellation record ${index + 1}`,
      is_active: true,
      created_by: null,
      cancelled_by: null,
      cancelled_at: null,
    }))

    server.use(
      http.get('*/api/v1/menus/holidays', ({ request }) => {
        const params = new URL(request.url).searchParams

        const filtered = records.filter((row) =>
          !(cancelled && row.id === 6 && params.get('status') === 'active'),
        )

        if (params.get('page') === '2') {
          if (filtered.length <= 5) {
            return HttpResponse.json(
              { code: 'invalid_page', detail: 'Invalid page.' },
              { status: 404 },
            )
          }

          return holidayPage(filtered.slice(5), 6, null, 'previous')
        }

        return holidayPage(
          filtered.slice(0, 5),
          filtered.length,
          filtered.length > 5 ? 'next' : null,
        )
      }),
      http.get('*/api/v1/menus/holidays/6/cancel-preview', () =>
        HttpResponse.json({
          id: 6,
          date: '2025-11-25',
          reservation_count: 2,
          affected_users: 2,
          total_toman: 200000,
        }),
      ),
      http.post('*/api/v1/menus/holidays/6/cancel', () => {
        cancelled = true
        cancelCount += 1

        return HttpResponse.json({
          id: 6,
          is_active: false,
          restored_count: 2,
        })
      }),
    )

    renderWithQueryClient(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))
    await screen.findByText('Cancellation record 1')

    await user.click(screen.getByRole('button', { name: 'فعال' }))

    await screen.findByText('Cancellation record 1')

    await user.click(screen.getByRole('button', { name: 'صفحه بعد' }))
    await screen.findByText('Cancellation record 6')

    await user.click(screen.getByRole('button', { name: 'لغو تعطیلی' }))

    await user.click(await screen.findByRole('button', {
      name: 'تأیید لغو تعطیلی',
    }))

    await screen.findByText('Cancellation record 1')

    expect(cancelCount).toBe(1)

    expect(screen.getByText(
      'تعطیلی لغو شد و ۲ رزرو بازیابی شد.',
    )).toBeInTheDocument()

    expect(screen.getByRole('button', {
      name: 'صفحه قبل',
    })).toBeDisabled()

    expect(screen.getByRole('button', {
      name: 'صفحه بعد',
    })).toBeDisabled()

    expect(screen.queryByText('Invalid page.')).not.toBeInTheDocument()
    expect(screen.queryByText('Cancellation record 6')).not.toBeInTheDocument()

    expect(screen.getByRole('button', {
      name: 'فعال',
    })).toHaveAttribute('aria-pressed', 'true')
  })

  it('preserves the current page after a temporary server failure', async () => {
    const user = userEvent.setup()
    let unavailable = false
    const requests: string[] = []

    const records = Array.from({ length: 6 }, (_, index) => ({
      id: index + 1,
      date: '2025-11-25',
      description: `Refresh record ${index + 1}`,
      is_active: true,
      created_by: null,
      cancelled_by: null,
      cancelled_at: null,
    }))

    server.use(
      http.get('*/api/v1/menus/holidays', ({ request }) => {
        const page = new URL(request.url).searchParams.get('page') ?? '1'

        requests.push(page)

        if (unavailable) {
          return HttpResponse.json(
            { detail: 'Temporary server error' },
            { status: 503 },
          )
        }

        return page === '2'
          ? holidayPage(records.slice(5), 6, null, 'previous')
          : holidayPage(records.slice(0, 5), 6, 'next')
      }),
    )

    renderWithQueryClient(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))
    await screen.findByText('Refresh record 1')

    await user.click(screen.getByRole('button', { name: 'صفحه بعد' }))
    await screen.findByText('Refresh record 6')

    unavailable = true

    await user.click(screen.getByRole('button', {
      name: 'تازه‌سازی تعطیلی‌ها',
    }))

    await screen.findByText('Temporary server error')

    expect(screen.queryByRole('button', {
      name: 'لغو تعطیلی',
    })).not.toBeInTheDocument()

    expect(requests).toEqual(['1', '2', '2'])

    unavailable = false

    await user.click(screen.getByRole('button', {
      name: 'تازه‌سازی تعطیلی‌ها',
    }))

    await screen.findByText('Refresh record 6')

    expect(requests).toEqual(['1', '2', '2', '2'])
    expect(screen.queryByText('Temporary server error')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'صفحه قبل' })).toBeEnabled()
  })

})
