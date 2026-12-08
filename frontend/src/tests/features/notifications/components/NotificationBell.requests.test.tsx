import { renderWithQueryClient } from '@tests/support/queryClient'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { server } from '@tests/support/server'
import NotificationBell from '@/features/notifications/components/NotificationBell'

function setupRequests() {
  const counts = {
    list: 0,
    unread: 0,
    read: 0,
    readAll: 0,
  }

  let isRead = false

  const notification = {
    id: 42,
    title: 'اعلان آزمایشی عملکرد',
    message: 'متن اعلان',
    notification_type: 'info',
    starts_at: '2026-12-06T08:00:00Z',
    read_at: null,
    is_read: false,
  }

  server.use(
    http.get('*/api/v1/notifications', () => {
      counts.list += 1

      return HttpResponse.json({
        count: 1,
        next: null,
        previous: null,
        results: [{
          ...notification,
          is_read: isRead,
          read_at: isRead
            ? '2026-12-06T09:00:00Z'
            : null,
        }],
      })
    }),

    http.get('*/api/v1/notifications/unread-count', () => {
      counts.unread += 1

      return HttpResponse.json({
        unread_count: isRead ? 0 : 1,
      })
    }),

    http.post('*/api/v1/notifications/42/read', () => {
      counts.read += 1
      isRead = true

      return HttpResponse.json({
        ...notification,
        is_read: true,
        read_at: '2026-12-06T09:00:00Z',
      })
    }),

    http.post('*/api/v1/notifications/read-all', () => {
      counts.readAll += 1
      isRead = true

      return HttpResponse.json({
        marked_read: 1,
        unread_count: 0,
      })
    }),
  )

  return counts
}

describe('Notification request measurements', () => {
  it('measures five open and close cycles', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

    renderWithQueryClient(<NotificationBell />)

    const bell = await screen.findByRole('button', {
      name: 'اعلان‌ها، 1 خوانده‌نشده',
    })

    for (let cycle = 0; cycle < 5; cycle++) {
      await user.click(bell)

      await screen.findByText('اعلان آزمایشی عملکرد')

      await user.keyboard('{Escape}')

      expect(
        screen.queryByRole('dialog'),
      ).not.toBeInTheDocument()
    }

    expect(counts).toEqual({
      list: 1,
      unread: 1,
      read: 0,
      readAll: 0,
    })

    console.info(
      'OPTIMIZED_NOTIFICATION_FIVE_OPENS=' +
      JSON.stringify(counts),
    )
  })

  it('measures reading one notification', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

    renderWithQueryClient(<NotificationBell />)

    await user.click(
      await screen.findByRole('button', {
        name: 'اعلان‌ها، 1 خوانده‌نشده',
      }),
    )

    await user.click(
      await screen.findByRole('button', {
        name: /اعلان آزمایشی عملکرد/,
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: 'اعلان‌ها',
        }),
      ).toBeInTheDocument()
    })

    expect(counts).toEqual({
      list: 2,
      unread: 2,
      read: 1,
      readAll: 0,
    })

    console.info(
      'OPTIMIZED_NOTIFICATION_READ=' +
      JSON.stringify(counts),
    )
  })

  it('measures marking all notifications as read', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

    renderWithQueryClient(<NotificationBell />)

    await user.click(
      await screen.findByRole('button', {
        name: 'اعلان‌ها، 1 خوانده‌نشده',
      }),
    )

    await screen.findByText('اعلان آزمایشی عملکرد')

    await user.click(
      screen.getByRole('button', {
        name: 'خواندن همه',
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: 'اعلان‌ها',
        }),
      ).toBeInTheDocument()
    })

    expect(counts).toEqual({
      list: 2,
      unread: 2,
      read: 0,
      readAll: 1,
    })

    console.info(
      'OPTIMIZED_NOTIFICATION_READ_ALL=' +
      JSON.stringify(counts),
    )
  })
})
