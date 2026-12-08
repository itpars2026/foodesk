import { StrictMode, useEffect } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import {
  useQueryClient,
} from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { api } from '@/api/client'
import type { User } from '@/api/types'
import { server } from '@tests/support/server'

const captureClient = vi.hoisted(() =>
  vi.fn<(client: QueryClient) => void>(),
)

vi.mock('@/components/layout/MainShell', () => ({
  default: function Shell({
    user,
    onLogout,
    onNavigate,
  }: {
    user: User
    onLogout: () => void
    onNavigate: (page: 'week' | 'history' | 'profile') => void
  }) {
    const client = useQueryClient()
    const location = useLocation()

    useEffect(() => {
      captureClient(client)
    }, [client, location.pathname])

    return (
      <>
        <span data-testid="authenticated-user">
          {user.username}
        </span>
        <span data-testid="authenticated-route">
          {location.pathname}
        </span>

        <button
          type="button"
          onClick={() => onNavigate('week')}
        >
          Test reservations
        </button>

        <button
          type="button"
          onClick={() => onNavigate('history')}
        >
          Test history
        </button>

        <button
          type="button"
          onClick={() => onNavigate('profile')}
        >
          Test profile
        </button>

        <button type="button" onClick={onLogout}>
          Test logout
        </button>
      </>
    )
  },
}))

vi.mock('@/pages/LoginPage', () => ({
  default: function Login({
    onSubmit,
  }: {
    onSubmit: (username: string, password: string) => void
  }) {
    return (
      <button
        type="button"
        onClick={() => onSubmit('test-user', 'test-password')}
      >
        Test login
      </button>
    )
  },
}))

function makeUser(id: number): User {
  return {
    id,
    username: String(1000 + id),
    first_name: '',
    last_name: '',
    is_active: true,
    is_superuser: false,
    must_change_password: false,
    roles: ['Employee'],
    permissions: [],
  }
}

function renderApp() {
  return render(
    <MemoryRouter initialEntries={['/reservations']}>
      <App />
    </MemoryRouter>,
  )
}

async function currentClient(): Promise<QueryClient> {
  await waitFor(() => {
    expect(captureClient).toHaveBeenCalled()
  })

  const calls = captureClient.mock.calls
  return calls[calls.length - 1][0]
}

describe('Authentication query security', () => {
  beforeEach(() => {
    sessionStorage.clear()
    captureClient.mockClear()
  })

  it('clears private cache after logout and isolates the next user', async () => {
    server.use(
      http.get('*/api/v1/auth/session', () =>
        HttpResponse.json(makeUser(1)),
      ),
      http.post('*/api/v1/auth/logout', () =>
        new HttpResponse(null, { status: 204 }),
      ),
      http.post('*/api/v1/auth/login', () =>
        HttpResponse.json(makeUser(2)),
      ),
    )

    renderApp()

    const first = await currentClient()
    first.setQueryData(['wallet'], 50000)

    fireEvent.click(screen.getByRole('button', {
      name: 'Test logout',
    }))

    const login = await screen.findByRole('button', {
      name: 'Test login',
    })

    await waitFor(() => {
      expect(first.getQueryCache().getAll()).toHaveLength(0)
    })

    fireEvent.click(login)

    await waitFor(() => {
      expect(screen.getByTestId('authenticated-user'))
        .toHaveTextContent('1002')
    })

    await waitFor(() => {
      expect(captureClient.mock.calls.length).toBeGreaterThan(1)
    })

    const second = await currentClient()

    expect(second).not.toBe(first)
    expect(second.getQueryData(['wallet'])).toBeUndefined()
  })

  it('preserves cache if logout fails', async () => {
    let logoutAttempts = 0

    server.use(
      http.get('*/api/v1/auth/session', () =>
        HttpResponse.json(makeUser(1)),
      ),
      http.post('*/api/v1/auth/logout', () => {
        logoutAttempts += 1

        return HttpResponse.json(
          { detail: 'Logout failed' },
          { status: 503 },
        )
      }),
    )

    renderApp()

    const client = await currentClient()
    client.setQueryData(['wallet'], 50000)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', {
        name: 'Test logout',
      }))
    })

    await waitFor(() => {
      expect(logoutAttempts).toBe(1)
    })

    expect(screen.getByTestId('authenticated-user'))
      .toHaveTextContent('1001')

    expect(client.getQueryData(['wallet'])).toBe(50000)
  })

  it('clears private cache after verified session expiration', async () => {
    let expired = false

    server.use(
      http.get('*/api/v1/auth/session', () =>
        HttpResponse.json(
          expired
            ? { authenticated: false }
            : makeUser(1),
        ),
      ),
      http.get('*/api/v1/private-probe', () =>
        HttpResponse.json(
          { detail: 'Forbidden' },
          { status: 403 },
        ),
      ),
    )

    renderApp()

    const client = await currentClient()
    client.setQueryData(['reservations'], ['private data'])

    expired = true

    await act(async () => {
      await expect(api('/private-probe'))
        .rejects.toMatchObject({ status: 403 })
    })

    await screen.findByRole('button', {
      name: 'Test login',
    })

    await waitFor(() => {
      expect(client.getQueryCache().getAll()).toHaveLength(0)
    })
  })

  it('does not clear private cache for a valid-session 403', async () => {
    server.use(
      http.get('*/api/v1/auth/session', () =>
        HttpResponse.json(makeUser(1)),
      ),
      http.get('*/api/v1/private-probe', () =>
        HttpResponse.json(
          { detail: 'Permission denied' },
          { status: 403 },
        ),
      ),
    )

    renderApp()

    const client = await currentClient()
    client.setQueryData(['wallet'], 50000)

    await act(async () => {
      await expect(api('/private-probe'))
        .rejects.toMatchObject({ status: 403 })
    })

    expect(screen.getByTestId('authenticated-user'))
      .toHaveTextContent('1001')

    expect(client.getQueryData(['wallet'])).toBe(50000)
  })
})


describe('Application route and StrictMode lifecycle', () => {
  beforeEach(() => {
    sessionStorage.clear()
    captureClient.mockClear()
  })

  it('preserves the private query client across authenticated routes', async () => {
    let sessionRequests = 0

    server.use(
      http.get('*/api/v1/auth/session', () => {
        sessionRequests += 1
        return HttpResponse.json(makeUser(1))
      }),
    )

    renderApp()

    const initialClient = await currentClient()

    const cacheKey = ['private', 'route-cache-probe']

    initialClient.setQueryData(cacheKey, {
      owner: 1,
      value: 250000,
    })

    const routes = [
      ['Test history', '/history'],
      ['Test profile', '/profile'],
      ['Test reservations', '/reservations'],
      ['Test history', '/history'],
      ['Test reservations', '/reservations'],
    ] as const

    for (const [button, pathname] of routes) {
      fireEvent.click(
        screen.getByRole('button', { name: button }),
      )

      await waitFor(() => {
        expect(
          screen.getByTestId('authenticated-route'),
        ).toHaveTextContent(pathname)
      })

      expect(await currentClient()).toBe(initialClient)

      expect(
        initialClient.getQueryData(cacheKey),
      ).toEqual({
        owner: 1,
        value: 250000,
      })
    }

    expect(sessionRequests).toBe(1)

    console.info('AUTH_ROUTE_SWITCHES=5')
    console.info('AUTH_ROUTE_SESSION_REQUESTS=1')
    console.info('AUTH_ROUTE_CACHE_PRESERVED=SUCCESS')
  })

  it('creates a new private cache after the same user logs in again', async () => {
    server.use(
      http.get('*/api/v1/auth/session', () =>
        HttpResponse.json(makeUser(1)),
      ),
      http.post('*/api/v1/auth/logout', () =>
        new HttpResponse(null, { status: 204 }),
      ),
      http.post('*/api/v1/auth/login', () =>
        HttpResponse.json(makeUser(1)),
      ),
    )

    renderApp()

    const first = await currentClient()
    const key = ['private', 'same-user-probe']

    first.setQueryData(key, 'previous session data')

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Test logout',
      }),
    )

    const login = await screen.findByRole('button', {
      name: 'Test login',
    })

    await waitFor(() => {
      expect(first.getQueryCache().getAll())
        .toHaveLength(0)
    })

    captureClient.mockClear()

    fireEvent.click(login)

    const second = await currentClient()

    expect(
      screen.getByTestId('authenticated-user'),
    ).toHaveTextContent('1001')

    expect(second).not.toBe(first)
    expect(second.getQueryData(key)).toBeUndefined()

    console.info('AUTH_SAME_USER_CACHE_RECREATED=SUCCESS')
  })

  it('deduplicates session bootstrap during root StrictMode effect replay', async () => {
    let sessionRequests = 0
    let effectRuns = 0
    let effectCleanups = 0

    function ReplayProbe() {
      useEffect(() => {
        effectRuns += 1

        return () => {
          effectCleanups += 1
        }
      }, [])

      return null
    }

    server.use(
      http.get('*/api/v1/auth/session', () => {
        sessionRequests += 1

        return HttpResponse.json({
          authenticated: false,
        })
      }),
    )

    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/reservations']}>
          <ReplayProbe />
          <App />
        </MemoryRouter>
      </StrictMode>,
    )

    await screen.findByRole('button', {
      name: 'Test login',
    })

    expect(effectRuns).toBe(2)
    expect(effectCleanups).toBe(1)
    expect(sessionRequests).toBe(1)

    console.info('AUTH_STRICT_EFFECT_RUNS=2')
    console.info('AUTH_STRICT_EFFECT_CLEANUPS=1')
    console.info('AUTH_STRICT_SESSION_REQUESTS=1')
    console.info('AUTH_ROOT_STRICT_BOOTSTRAP_SAFE=SUCCESS')
  })

  it('preserves private cache during StrictMode replay and clears it on real unmount', async () => {
    let sessionRequests = 0

    const key = ['private', 'strict-mode-probe']

    captureClient.mockImplementation((client) => {
      if (client.getQueryData(key) === undefined) {
        client.setQueryData(key, 'active session data')
      }
    })

    try {
      server.use(
        http.get('*/api/v1/auth/session', () => {
          sessionRequests += 1
          return HttpResponse.json(makeUser(1))
        }),
      )

      const view = render(
        <StrictMode>
          <MemoryRouter initialEntries={['/reservations']}>
            <App />
          </MemoryRouter>
        </StrictMode>,
      )

      const client = await currentClient()

      await act(async () => {
        await Promise.resolve()
      })

      expect(
        captureClient.mock.calls.length,
      ).toBeGreaterThanOrEqual(2)

      expect(
        captureClient.mock.calls.every(
          ([captured]) => captured === client,
        ),
      ).toBe(true)

      expect(client.getQueryData(key))
        .toBe('active session data')

      expect(sessionRequests).toBe(1)

      view.unmount()

      await waitFor(() => {
        expect(client.getQueryCache().getAll())
          .toHaveLength(0)
      })

      console.info('AUTH_STRICT_CACHE_PRESERVED=SUCCESS')
    } finally {
      captureClient.mockReset()
    }
  })
})
