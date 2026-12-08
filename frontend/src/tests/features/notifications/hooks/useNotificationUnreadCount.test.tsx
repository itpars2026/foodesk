import { StrictMode } from 'react'
import {
  act,
  screen,
  waitFor,
} from '@testing-library/react'

import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import {
  useNotificationUnreadCount,
} from '@/features/notifications/hooks/useNotificationUnreadCount'

const endpoint = '*/api/v1/notifications/unread-count'

function Probe() {
  const {
    unreadCount,
    unreadLoading,
    unreadError,
  } = useNotificationUnreadCount()

  return (
    <div>
      <span data-testid="unread-count">
        {unreadCount}
      </span>

      <span data-testid="unread-loading">
        {String(unreadLoading)}
      </span>

      <span data-testid="unread-error">
        {String(unreadError)}
      </span>
    </div>
  )
}

async function expectCount(count: number) {
  await waitFor(() => {
    expect(
      screen.getByTestId('unread-count'),
    ).toHaveTextContent(
      new RegExp(`^${count}$`),
    )

    expect(
      screen.getByTestId('unread-loading'),
    ).toHaveTextContent('false')
  })
}

describe('Notification unread count lifecycle', () => {
  it('loads the initial unread count', async () => {
    let requests = 0

    server.use(
      http.get(endpoint, () => {
        requests += 1

        return HttpResponse.json({
          unread_count: 7,
        })
      }),
    )

    renderWithQueryClient(<Probe />)

    await expectCount(7)

    expect(requests).toBe(1)
  })

  it('refreshes after a native window focus event', async () => {
    let count = 3
    let requests = 0

    server.use(
      http.get(endpoint, () => {
        requests += 1

        return HttpResponse.json({
          unread_count: count,
        })
      }),
    )

    renderWithQueryClient(<Probe />)

    await expectCount(3)

    count = 9

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })

    await expectCount(9)

    expect(requests).toBe(2)
  })

  it('refreshes when the document becomes visible', async () => {
    let count = 2
    let requests = 0

    const visibility = vi.spyOn(
      document,
      'visibilityState',
      'get',
    )

    visibility.mockReturnValue('visible')

    server.use(
      http.get(endpoint, () => {
        requests += 1

        return HttpResponse.json({
          unread_count: count,
        })
      }),
    )

    try {
      renderWithQueryClient(<Probe />)

      await expectCount(2)

      visibility.mockReturnValue('hidden')

      await act(async () => {
        document.dispatchEvent(
          new Event('visibilitychange'),
        )
      })

      expect(requests).toBe(1)

      count = 6

      visibility.mockReturnValue('visible')

      await act(async () => {
        document.dispatchEvent(
          new Event('visibilitychange'),
        )
      })

      await expectCount(6)

      expect(requests).toBe(2)
    } finally {
      visibility.mockRestore()
    }
  })

  it('preserves the last count after a temporary network failure', async () => {
    let unavailable = false
    let requests = 0

    server.use(
      http.get(endpoint, () => {
        requests += 1

        if (unavailable) {
          return HttpResponse.json(
            { detail: 'Temporary server error' },
            { status: 503 },
          )
        }

        return HttpResponse.json({
          unread_count: 8,
        })
      }),
    )

    renderWithQueryClient(<Probe />)

    await expectCount(8)

    unavailable = true

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })

    await waitFor(() => {
      expect(
        screen.getByTestId('unread-error'),
      ).toHaveTextContent('true')
    })

    await expectCount(8)

    expect(requests).toBe(2)
  })

  it('shares one cached count between multiple consumers', async () => {
    let requests = 0

    server.use(
      http.get(endpoint, () => {
        requests += 1

        return HttpResponse.json({
          unread_count: 5,
        })
      }),
    )

    renderWithQueryClient(
      <>
        <Probe />
        <Probe />
      </>,
    )

    await waitFor(() => {
      for (
        const element of
        screen.getAllByTestId('unread-count')
      ) {
        expect(element).toHaveTextContent(/^5$/)
      }
    })

    expect(requests).toBe(1)
  })

  it('deduplicates focus refreshes while a request is pending', async () => {
    let requests = 0

    let release!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.get(endpoint, async () => {
        requests += 1

        if (requests > 1) {
          await pending
        }

        return HttpResponse.json({
          unread_count: requests === 1 ? 2 : 12,
        })
      }),
    )

    try {
      renderWithQueryClient(<Probe />)

      await expectCount(2)

      await act(async () => {
        window.dispatchEvent(new Event('focus'))
      })

      await waitFor(() => {
        expect(requests).toBe(2)
      })

      await act(async () => {
        window.dispatchEvent(new Event('focus'))
        window.dispatchEvent(new Event('focus'))
        window.dispatchEvent(new Event('focus'))
      })

      release()

      await expectCount(12)

      expect(requests).toBe(2)
    } finally {
      release()
    }
  })

  it('removes its focus listener after unmount under StrictMode', async () => {
    server.use(
      http.get(endpoint, () =>
        HttpResponse.json({
          unread_count: 1,
        }),
      ),
    )

    const view = renderWithQueryClient(
      <StrictMode>
        <Probe />
      </StrictMode>,
    )

    await expectCount(1)

    const spy = vi.spyOn(
      view.queryClient,
      'refetchQueries',
    )

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })

    expect(spy).toHaveBeenCalledTimes(1)

    expect(spy).toHaveBeenCalledWith(
      {
        queryKey: queryKeys.notifications.unread,
        exact: true,
        type: 'active',
      },
      {
        cancelRefetch: false,
      },
    )

    await waitFor(() => {
      expect(
        view.queryClient.isFetching(),
      ).toBe(0)
    })

    view.unmount()

    spy.mockClear()

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })

    expect(spy).not.toHaveBeenCalled()
  })
})

describe('Combined notification browser events', () => {
  it('deduplicates focus and visibility events during a pending refresh', async () => {
    let requests = 0

    let release!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    const visibility = vi.spyOn(
      document,
      'visibilityState',
      'get',
    )

    visibility.mockReturnValue('visible')

    server.use(
      http.get(endpoint, async () => {
        requests += 1

        if (requests > 1) {
          await pending
        }

        return HttpResponse.json({
          unread_count: requests === 1 ? 2 : 15,
        })
      }),
    )

    try {
      renderWithQueryClient(<Probe />)

      await expectCount(2)

      await act(async () => {
        window.dispatchEvent(new Event('focus'))
      })

      await waitFor(() => {
        expect(requests).toBe(2)
      })

      await act(async () => {
        document.dispatchEvent(
          new Event('visibilitychange'),
        )

        window.dispatchEvent(new Event('focus'))

        document.dispatchEvent(
          new Event('visibilitychange'),
        )
      })

      release()

      await expectCount(15)

      expect(requests).toBe(2)
    } finally {
      release()
      visibility.mockRestore()
    }
  })

  it('removes its visibility listener after unmount', async () => {
    server.use(
      http.get(endpoint, () =>
        HttpResponse.json({
          unread_count: 4,
        }),
      ),
    )

    const visibility = vi.spyOn(
      document,
      'visibilityState',
      'get',
    )

    visibility.mockReturnValue('visible')

    try {
      const view = renderWithQueryClient(
        <StrictMode>
          <Probe />
        </StrictMode>,
      )

      await expectCount(4)

      const spy = vi.spyOn(
        view.queryClient,
        'refetchQueries',
      )

      view.unmount()

      await act(async () => {
        document.dispatchEvent(
          new Event('visibilitychange'),
        )
      })

      expect(spy).not.toHaveBeenCalled()
    } finally {
      visibility.mockRestore()
    }
  })
})
