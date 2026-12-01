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
      date: tomorrow(),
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

})
