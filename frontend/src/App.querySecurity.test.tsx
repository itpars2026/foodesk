import { useEffect } from 'react'
import { MemoryRouter } from 'react-router'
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

import App from './App'
import { api } from './api/client'
import type { User } from './api/types'
import { server } from './test/server'

const captureClient = vi.hoisted(() =>
  vi.fn<(client: QueryClient) => void>(),
)

vi.mock('./components/layout/MainShell', () => ({
  default: function Shell({
    user,
    onLogout,
  }: {
    user: User
    onLogout: () => void
  }) {
    const client = useQueryClient()

    useEffect(() => {
      captureClient(client)
    }, [client])

    return (
      <>
        <span data-testid="authenticated-user">
          {user.username}
        </span>
        <button type="button" onClick={onLogout}>
          Test logout
        </button>
      </>
    )
  },
}))

vi.mock('./pages/LoginPage', () => ({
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
