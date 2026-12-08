import { renderWithQueryClient } from '@tests/support/queryClient'
import { queryKeys } from '@/app/queryKeys'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { server } from '@tests/support/server'
import HolidayManagement from '@/features/holidays/components/HolidayManagement'

function setupRequests() {
  const counts = {
    list: 0,
    preview: 0,
    create: 0,
  }

  server.use(
    http.get('*/api/v1/menus/holidays', () => {
      counts.list += 1

      return HttpResponse.json({
        count: 0,
        next: null,
        previous: null,
        results: [],
      })
    }),

    http.get(
      '*/api/v1/menus/holidays/preview',
      ({ request }) => {
        counts.preview += 1

        return HttpResponse.json({
          date: new URL(request.url).searchParams.get('date'),
          is_holiday: false,
          reservation_count: 10,
          affected_users: 10,
          total_toman: 1000000,
        })
      },
    ),

    http.post('*/api/v1/menus/holidays', () => {
      counts.create += 1
      return HttpResponse.json({ id: 91 }, { status: 201 })
    }),
  )

  return counts
}

describe('Holiday request measurements', () => {
  it('does not request holidays until management is opened', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

    const view = renderWithQueryClient(
      <HolidayManagement />,
    )

    const details = screen
      .getByText('مدیریت تعطیلی‌های سازمانی')
      .closest('details')

    expect(details).not.toBeNull()
    expect(details).not.toHaveAttribute('open')

    expect(
      view.queryClient.getQueryState(
        queryKeys.holidays.list('all', 1),
      )?.fetchStatus,
    ).toBe('idle')

    expect(counts.list).toBe(0)

    console.info(
      'OPTIMIZED_HOLIDAY_COLLAPSED=' +
      JSON.stringify(counts),
    )

    await user.click(
      screen.getByText('مدیریت تعطیلی‌های سازمانی'),
    )

    await screen.findByText(
      'تعطیلی سازمانی ثبت نشده است.',
    )

    await waitFor(() => {
      expect(counts.list).toBe(1)
    })
  })

  it('measures switching between holiday filters', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

    renderWithQueryClient(<HolidayManagement />)

    await user.click(
      screen.getByText('مدیریت تعطیلی‌های سازمانی'),
    )

    await screen.findByText(
      'تعطیلی سازمانی ثبت نشده است.',
    )

    const filters = [
      ['فعال', 'تعطیلی فعالی وجود ندارد.'],
      ['لغوشده', 'تعطیلی لغوشده‌ای وجود ندارد.'],
      ['همه', 'تعطیلی سازمانی ثبت نشده است.'],
      ['فعال', 'تعطیلی فعالی وجود ندارد.'],
    ]

    for (const [label, emptyMessage] of filters) {
      await user.click(
        screen.getByRole('button', { name: label }),
      )

      await screen.findByText(emptyMessage)
    }

    expect(counts.list).toBe(5)

    console.info(
      'OPTIMIZED_HOLIDAY_FILTERS=' +
      JSON.stringify(counts),
    )
  })

  it('measures repeated explicit previews', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

    renderWithQueryClient(<HolidayManagement />)

    await user.click(
      screen.getByText('مدیریت تعطیلی‌های سازمانی'),
    )

    await screen.findByText(
      'تعطیلی سازمانی ثبت نشده است.',
    )

    await user.type(
      screen.getByRole('textbox', {
        name: 'دلیل تعطیلی',
      }),
      'تعطیلی آزمایشی',
    )

    for (let cycle = 0; cycle < 3; cycle++) {
      await user.click(
        screen.getByRole('button', {
          name: 'بررسی رزروهای تحت تأثیر',
        }),
      )

      await screen.findByText('تأیید نهایی تعطیلی')

      await user.click(
        screen.getByRole('button', {
          name: 'انصراف',
        }),
      )
    }

    expect(counts.preview).toBe(3)
    expect(counts.create).toBe(0)

    console.info(
      'OPTIMIZED_HOLIDAY_PREVIEWS=' +
      JSON.stringify(counts),
    )
  })
})

describe('Holiday mutation request efficiency', () => {
  it('refreshes the holiday list exactly once after creation', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

    const view = renderWithQueryClient(
      <HolidayManagement />,
    )

    await user.click(
      screen.getByText('مدیریت تعطیلی‌های سازمانی'),
    )

    await screen.findByText(
      'تعطیلی سازمانی ثبت نشده است.',
    )

    expect(counts.list).toBe(1)

    await user.type(
      screen.getByRole('textbox', {
        name: 'دلیل تعطیلی',
      }),
      'تعطیلی آزمایشی',
    )

    await user.click(
      screen.getByRole('button', {
        name: 'بررسی رزروهای تحت تأثیر',
      }),
    )

    await screen.findByText('تأیید نهایی تعطیلی')

    await user.click(
      screen.getByRole('button', {
        name: 'تأیید و ثبت تعطیلی',
      }),
    )

    await screen.findByText(
      'تعطیلی ثبت شد. رزروهای فعال این تاریخ لغو شدند.',
    )

    await waitFor(() => {
      expect(
        view.queryClient.isFetching(),
      ).toBe(0)

      expect(
        view.queryClient.isMutating(),
      ).toBe(0)
    })

    expect(counts).toEqual({
      list: 2,
      preview: 1,
      create: 1,
    })

    console.info(
      'OPTIMIZED_HOLIDAY_CREATE=' +
      JSON.stringify(counts),
    )
  })
})
