import { queryKeys } from '@/app/queryKeys'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { server } from '@tests/support/server'
import NotificationBell from '@/features/notifications/components/NotificationBell'

const base = '*/api/v1/notifications'

const notification = {
  id: 42,
  title: 'اعلان تستی',
  message: 'متن اعلان آزمایشی',
  notification_type: 'info' as const,
  starts_at: '2026-11-24T08:00:00Z',
  read_at: null as string | null,
  is_read: false,
}

function mockNotifications(
  items = [notification],
  unread = items.filter((item) => !item.is_read).length,
) {
  let count = unread
  let currentItems = items.map((item) => ({ ...item }))

  server.use(
    http.get(`${base}/unread-count`, () =>
      HttpResponse.json({ unread_count: count }),
    ),

    http.get(base, () =>
      HttpResponse.json({
        count: items.length,
        next: null,
        previous: null,
        results: currentItems,
      }),
    ),

    http.post(`${base}/42/read`, () => {
      count = Math.max(0, count - 1)

      currentItems = currentItems.map((item) =>
        item.id === 42
          ? {
              ...item,
              is_read: true,
              read_at: '2026-11-24T09:00:00Z',
            }
          : item,
      )

      return HttpResponse.json({
        ...notification,
        is_read: true,
        read_at: '2026-11-24T09:00:00Z',
      })
    }),

    http.post(`${base}/read-all`, () => {
      const markedRead = count
      count = 0

      currentItems = currentItems.map((item) => ({
        ...item,
        is_read: true,
        read_at: item.read_at ?? '2026-11-24T09:00:00Z',
      }))

      return HttpResponse.json({
        marked_read: markedRead,
        unread_count: 0,
      })
    }),
  )
}

describe('NotificationBell', () => {
  it('shows unread count', async () => {
    mockNotifications([notification], 3)

    renderWithQueryClient(<NotificationBell />)

    expect(
      await screen.findByRole('button', {
        name: 'اعلان‌ها، 3 خوانده‌نشده',
      }),
    ).toBeInTheDocument()
  })

  it('opens and displays notifications', async () => {
    mockNotifications()

    const user = userEvent.setup()
    renderWithQueryClient(<NotificationBell />)

    await user.click(
      screen.getByRole('button', { name: /اعلان‌ها/ }),
    )

    const dialog = await screen.findByRole('dialog', {
      name: 'اعلان‌های سامانه',
    })

    expect(
      await within(dialog).findByText('اعلان تستی'),
    ).toBeInTheDocument()

    expect(
      within(dialog).getByText('متن اعلان آزمایشی'),
    ).toBeInTheDocument()
  })

  it('marks an individual notification as read', async () => {
    mockNotifications()

    const user = userEvent.setup()
    renderWithQueryClient(<NotificationBell />)

    await user.click(
      screen.getByRole('button', { name: /اعلان‌ها/ }),
    )

    const notificationButton = await screen.findByRole('button', {
      name: /اعلان تستی/,
    })

    await user.click(notificationButton)

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'اعلان‌ها' }),
      ).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(
        screen.queryByLabelText('خوانده‌نشده'),
      ).not.toBeInTheDocument()
    })
  })

  it('marks all notifications as read', async () => {
    mockNotifications()

    const user = userEvent.setup()
    renderWithQueryClient(<NotificationBell />)

    await user.click(
      screen.getByRole('button', { name: /اعلان‌ها/ }),
    )

    await screen.findByText('اعلان تستی')

    await user.click(
      screen.getByRole('button', { name: 'خواندن همه' }),
    )

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'اعلان‌ها' }),
      ).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(
        screen.queryByLabelText('خوانده‌نشده'),
      ).not.toBeInTheDocument()
    })
  })

  it('closes the panel when Escape is pressed', async () => {
    mockNotifications()

    const user = userEvent.setup()
    renderWithQueryClient(<NotificationBell />)

    await user.click(
      screen.getByRole('button', { name: /اعلان‌ها/ }),
    )

    expect(
      screen.getByRole('dialog'),
    ).toBeInTheDocument()

    await user.keyboard('{Escape}')

    expect(
      screen.queryByRole('dialog'),
    ).not.toBeInTheDocument()
  })

  it('shows API errors instead of a misleading empty state', async () => {
    server.use(
      http.get(`${base}/unread-count`, () =>
        HttpResponse.json({ unread_count: 0 }),
      ),
      http.get(base, () =>
        HttpResponse.json(
          { detail: 'Server error' },
          { status: 500 },
        ),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<NotificationBell />)

    await user.click(
      screen.getByRole('button', { name: /اعلان‌ها/ }),
    )

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent('دریافت اعلان‌ها انجام نشد')

    expect(
      screen.queryByText('اعلانی برای نمایش وجود ندارد.'),
    ).not.toBeInTheDocument()
  })

  it('ignores an outdated response after closing and reopening', async () => {
    let resolveFirst: (() => void) | undefined
    let requestCount = 0

    server.use(
      http.get(`${base}/unread-count`, () =>
        HttpResponse.json({ unread_count: 0 }),
      ),

      http.get(base, async () => {
        requestCount += 1

        if (requestCount === 1) {
          await new Promise<void>((resolve) => {
            resolveFirst = resolve
          })

          return HttpResponse.json({
            count: 1,
            next: null,
            previous: null,
            results: [{
              ...notification,
              id: 101,
              title: 'اعلان قدیمی',
            }],
          })
        }

        return HttpResponse.json({
          count: 1,
          next: null,
          previous: null,
          results: [{
            ...notification,
            id: 102,
            title: 'اعلان جدید',
          }],
        })
      }),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<NotificationBell />)

    const bell = screen.getByRole('button', { name: 'اعلان‌ها' })

    await user.click(bell)

    await waitFor(() => {
      expect(resolveFirst).toBeDefined()
    })

    // Close while the first request is still pending.
    await user.click(bell)

    // Reopening starts a newer request.
    await user.click(bell)

    expect(
      await screen.findByText('اعلان جدید'),
    ).toBeInTheDocument()

    // Now deliver the older response.
    await act(async () => {
      resolveFirst?.()
    })

    expect(
      screen.getByText('اعلان جدید'),
    ).toBeInTheDocument()

    expect(
      screen.queryByText('اعلان قدیمی'),
    ).not.toBeInTheDocument()

    expect(requestCount).toBe(2)
  })

})

describe('NotificationBell portal accessibility', () => {
  it('renders its panel in a portal outside the header', async () => {
    mockNotifications()

    const user = userEvent.setup()
    const { container } = renderWithQueryClient(<NotificationBell />)

    await user.click(
      screen.getByRole('button', { name: /اعلان‌ها/ }),
    )

    const dialog = screen.getByRole('dialog', {
      name: 'اعلان‌های سامانه',
    })

    expect(dialog.parentElement).toBe(document.body)
    expect(container.contains(dialog)).toBe(false)

    expect(
      await within(dialog).findByText('اعلان تستی'),
    ).toBeInTheDocument()
  })

  it('returns keyboard focus to the bell after Escape', async () => {
    mockNotifications()

    const user = userEvent.setup()
    renderWithQueryClient(<NotificationBell />)

    const bell = screen.getByRole('button', {
      name: /اعلان‌ها/,
    })

    await user.click(bell)

    const dialog = screen.getByRole('dialog')

    await waitFor(() => {
      expect(dialog).toHaveFocus()
    })

    await user.keyboard('{Escape}')

    expect(
      screen.queryByRole('dialog'),
    ).not.toBeInTheDocument()

    expect(bell).toHaveFocus()
  })

  it('closes the portal panel when clicking outside', async () => {
    mockNotifications()

    const user = userEvent.setup()
    renderWithQueryClient(<NotificationBell />)

    await user.click(
      screen.getByRole('button', { name: /اعلان‌ها/ }),
    )

    expect(
      screen.getByRole('dialog'),
    ).toBeInTheDocument()

    await user.click(document.body)

    expect(
      screen.queryByRole('dialog'),
    ).not.toBeInTheDocument()
  })
})

describe('Shared notification bell safety', () => {
  it('shares one initial request between desktop and mobile bells', async () => {
    let requests = 0

    server.use(
      http.get(`${base}/unread-count`, () => {
        requests += 1

        return HttpResponse.json({
          unread_count: 3,
        })
      }),
    )

    renderWithQueryClient(
      <>
        <NotificationBell />
        <NotificationBell />
      </>,
    )

    await waitFor(() => {
      expect(
        screen.getAllByRole('button', {
          name: 'اعلان‌ها، 3 خوانده‌نشده',
        }),
      ).toHaveLength(2)
    })

    expect(requests).toBe(1)
  })

  it('synchronizes both bell badges after reading a notification', async () => {
    mockNotifications()

    const user = userEvent.setup()

    renderWithQueryClient(
      <>
        <NotificationBell />
        <NotificationBell />
      </>,
    )

    await waitFor(() => {
      expect(
        screen.getAllByRole('button', {
          name: 'اعلان‌ها، 1 خوانده‌نشده',
        }),
      ).toHaveLength(2)
    })

    await user.click(
      screen.getAllByRole('button', {
        name: 'اعلان‌ها، 1 خوانده‌نشده',
      })[0],
    )

    await user.click(
      await screen.findByRole('button', {
        name: /اعلان تستی/,
      }),
    )

    await waitFor(() => {
      expect(
        screen.getAllByRole('button', {
          name: /^اعلان‌ها$/,
        }),
      ).toHaveLength(2)
    })
  })

  it('prevents a conflicting read-all operation during a pending read', async () => {
    mockNotifications()

    let readRequests = 0
    let readAllRequests = 0

    let release!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.post(`${base}/42/read`, async () => {
        readRequests += 1

        await pending

        return HttpResponse.json({
          ...notification,
          is_read: true,
          read_at: '2026-12-06T09:00:00Z',
        })
      }),

      http.post(`${base}/read-all`, () => {
        readAllRequests += 1

        return HttpResponse.json({
          marked_read: 1,
          unread_count: 0,
        })
      }),
    )

    const user = userEvent.setup()

    const view = renderWithQueryClient(
      <>
        <NotificationBell />
        <NotificationBell />
      </>,
    )

    try {
      await waitFor(() => {
        expect(
          screen.getAllByRole('button', {
            name: 'اعلان‌ها، 1 خوانده‌نشده',
          }),
        ).toHaveLength(2)
      })

      await user.click(
        screen.getAllByRole('button', {
          name: 'اعلان‌ها، 1 خوانده‌نشده',
        })[0],
      )

      await user.click(
        await screen.findByRole('button', {
          name: /اعلان تستی/,
        }),
      )

      await waitFor(() => {
        expect(readRequests).toBe(1)
      })

      await user.keyboard('{Escape}')

      await user.click(
        screen.getAllByRole('button', {
          name: 'اعلان‌ها، 1 خوانده‌نشده',
        })[1],
      )

      const readAllButton = await screen.findByRole(
        'button',
        { name: 'خواندن همه' },
      )

      expect(readAllButton).toBeDisabled()

      await user.click(readAllButton)

      expect(readAllRequests).toBe(0)
      expect(readRequests).toBe(1)

      release()

      await waitFor(() => {
        expect(view.queryClient.isMutating()).toBe(0)
      })
    } finally {
      release()
    }
  })
})

describe('Notification refresh and cancellation safety', () => {
  it('distinguishes successful reading from a failed list refresh', async () => {
    mockNotifications()

    let readRequests = 0
    let listRequests = 0
    let readCompleted = false

    server.use(
      http.get(base, () => {
        listRequests += 1

        if (readCompleted) {
          return HttpResponse.json(
            { detail: 'Temporary server error' },
            { status: 503 },
          )
        }

        return HttpResponse.json({
          count: 1,
          next: null,
          previous: null,
          results: [notification],
        })
      }),

      http.get(`${base}/unread-count`, () =>
        HttpResponse.json({
          unread_count: readCompleted ? 0 : 1,
        }),
      ),

      http.post(`${base}/42/read`, () => {
        readRequests += 1
        readCompleted = true

        return HttpResponse.json({
          ...notification,
          is_read: true,
          read_at: '2026-12-06T09:00:00Z',
        })
      }),
    )

    const user = userEvent.setup()

    renderWithQueryClient(
      <NotificationBell />,
    )

    await user.click(
      screen.getByRole('button', {
        name: /اعلان‌ها/,
      }),
    )

    await user.click(
      await screen.findByRole('button', {
        name: /اعلان تستی/,
      }),
    )

    await screen.findByText(
      /عملیات انجام شد، اما تازه‌سازی اعلان‌ها ناموفق بود/,
    )

    expect(readRequests).toBe(1)
    expect(listRequests).toBe(2)

    expect(
      screen.queryByText(
        'ثبت وضعیت خوانده‌شدن انجام نشد.',
      ),
    ).not.toBeInTheDocument()

    expect(
      screen.getByRole('button', {
        name: /^اعلان‌ها$/,
      }),
    ).toBeInTheDocument()
  })

  it('cancels a pending list request when the panel closes', async () => {
    mockNotifications()

    const xhrAbort = vi.spyOn(
      XMLHttpRequest.prototype,
      'abort',
    )

    let listRequests = 0

    let release!: () => void
    let markOldResponseReturned!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    const oldResponseReturned = new Promise<void>((resolve) => {
      markOldResponseReturned = resolve
    })

    server.use(
      http.get(base, async () => {
        const requestNumber = ++listRequests

        if (requestNumber === 1) {
          await pending
        }

        const response = HttpResponse.json({
          count: 1,
          next: null,
          previous: null,
          results: [
            {
              ...notification,
              title: requestNumber === 1
                ? 'پاسخ قدیمی'
                : 'پاسخ جدید',
            },
          ],
        })

        if (requestNumber === 1) {
          markOldResponseReturned()
        }

        return response
      }),
    )

    const user = userEvent.setup()

    const view = renderWithQueryClient(
      <NotificationBell />,
    )

    const client = view.queryClient
    const key = queryKeys.notifications.list

    try {
      await screen.findByRole('button', {
        name: 'اعلان‌ها، 1 خوانده‌نشده',
      })

      await user.click(
        screen.getByRole('button', {
          name: /اعلان‌ها/,
        }),
      )

      await waitFor(() => {
        expect(listRequests).toBe(1)
        expect(
          client.getQueryState(key)?.fetchStatus,
        ).toBe('fetching')
      })

      xhrAbort.mockClear()

      await user.keyboard('{Escape}')

      await waitFor(() => {
        expect(xhrAbort).toHaveBeenCalledTimes(1)

        expect(
          client.getQueryState(key)?.fetchStatus,
        ).toBe('idle')
      })

      expect(
        client.getQueryData(key),
      ).toBeUndefined()

      expect(
        screen.queryByRole('dialog'),
      ).not.toBeInTheDocument()

      await user.click(
        screen.getByRole('button', {
          name: /اعلان‌ها/,
        }),
      )

      await screen.findByText('پاسخ جدید')

      const freshData = client.getQueryData(key)

      expect(freshData).toBeDefined()

      await act(async () => {
        release()
        await oldResponseReturned

        await new Promise<void>((resolve) => {
          setTimeout(resolve, 100)
        })
      })

      expect(
        screen.queryByText('پاسخ قدیمی'),
      ).not.toBeInTheDocument()

      expect(
        screen.getByText('پاسخ جدید'),
      ).toBeInTheDocument()

      expect(
        client.getQueryData(key),
      ).toEqual(freshData)

      expect(listRequests).toBe(2)

      console.info(
        'NOTIFICATION_ABORT_VERIFIED=' +
        JSON.stringify({
          xhrAbortCalls: xhrAbort.mock.calls.length,
          listRequests,
          staleResponseRejected: true,
        }),
      )
    } finally {
      release()
      xhrAbort.mockRestore()
    }
  })
})
