import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'

import HolidayManagement from './HolidayManagement'
import { server } from '../../test/server'
import { addDays, dateToIso } from '../../utils/date'

const tomorrow = () => dateToIso(addDays(new Date(), 1))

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

    render(<HolidayManagement />)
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
        if (getCount === 1) return HttpResponse.json([])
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

    render(<HolidayManagement />)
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

    render(<HolidayManagement />)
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
        HttpResponse.json([{
          id: 22,
          date: '2026-12-02',
          description: 'تعطیلی آزمایشی',
        }]),
      ),
    )

    render(<HolidayManagement />)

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
        HttpResponse.json([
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

    render(<HolidayManagement />)

    const user = userEvent.setup()
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))

    expect(await screen.findByText('تعطیلی با ثبت‌کننده')).toBeInTheDocument()
    expect(screen.getByText('ثبت‌کننده: علی رضایی')).toBeInTheDocument()
    expect(screen.getByText('کد پرسنلی: 12345')).toBeInTheDocument()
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

        return HttpResponse.json([{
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

    render(<HolidayManagement />)
    await user.click(screen.getByText('مدیریت تعطیلی‌های سازمانی'))
    await initialRequestStarted

    await user.click(screen.getByRole('button', {
      name: 'تازه‌سازی تعطیلی‌ها',
    }))

    expect(await screen.findByText('فهرست جدید')).toBeInTheDocument()

    releaseOldResponse?.(HttpResponse.json([{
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

    render(<HolidayManagement />)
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
        HttpResponse.json([{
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

    render(<HolidayManagement />)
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

    expect(await screen.findByText('وضعیت: لغوشده')).toBeInTheDocument()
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
        HttpResponse.json([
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

    render(<HolidayManagement />)
    await userEvent.setup().click(
      screen.getByText('مدیریت تعطیلی‌های سازمانی'),
    )

    await screen.findByText('تعطیلی لغوشده قبلی')

    expect(screen.queryByRole('button', {
      name: 'لغو تعطیلی',
    })).not.toBeInTheDocument()

    expect(screen.getByText('لغوکننده: مدیر تغذیه')).toBeInTheDocument()
    expect(screen.getByText('وضعیت: لغوشده')).toBeInTheDocument()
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
        HttpResponse.json(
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

    render(<HolidayManagement />)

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

    await screen.findByText('وضعیت: فعال')

    expect(postCount).toBe(1)
    expect(screen.getByText('وضعیت: لغوشده')).toBeInTheDocument()

    await user.type(
      screen.getByRole('textbox', { name: 'دلیل تعطیلی' }),
      'تلاش برای ثبت تکراری',
    )

    expect(screen.getByRole('button', {
      name: 'بررسی رزروهای تحت تأثیر',
    })).toBeDisabled()
  })
})
