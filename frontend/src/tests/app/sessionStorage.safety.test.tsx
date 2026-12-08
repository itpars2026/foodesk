import type { ReactNode } from 'react'

import {
  act,
  renderHook,
  waitFor,
} from '@testing-library/react'

import { MemoryRouter } from 'react-router'

import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import type { User } from '@/api/types'

import {
  getSession,
  login,
  logout,
} from '@/api/endpoints'

import {
  SESSION_EXPIRED_EVENT,
} from '@/api/client'

import {
  saveDestination,
  requestedDestination,
  clearDestination,
} from '@/app/loginDestination'

import { useAppSession } from '@/app/useAppSession'

vi.mock('@/api/endpoints', () => ({
  getSession: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}))

const employee: User = {
  id: 1,
  username: '1001',
  first_name: '',
  last_name: '',
  is_active: true,
  is_superuser: false,
  must_change_password: false,
  roles: ['Employee'],
  permissions: [],
}

function storageError(): DOMException {
  return new DOMException(
    'Storage access denied',
    'SecurityError',
  )
}

function Wrapper({
  children,
}: {
  children: ReactNode
}) {
  return (
    <MemoryRouter initialEntries={['/login']}>
      {children}
    </MemoryRouter>
  )
}

async function setupAuthenticated() {
  vi.mocked(getSession).mockResolvedValue(employee)

  const view = renderHook(
    () => useAppSession(),
    { wrapper: Wrapper },
  )

  await waitFor(() => {
    expect(view.result.current.booting).toBe(false)
  })

  expect(view.result.current.user).toEqual(employee)

  return view
}

describe('Session storage failure protection', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    sessionStorage.clear()
    window.history.replaceState({}, '', '/history')
  })

  it('uses a safe fallback when destination storage cannot be read', () => {
    const read = vi.spyOn(
      Storage.prototype,
      'getItem',
    ).mockImplementation(() => {
      throw storageError()
    })

    try {
      expect(
        requestedDestination('/history'),
      ).toBe('/history')

      expect(
        requestedDestination('https://example.com'),
      ).toBe('/reservations')

      console.info('AUTH_STORAGE_READ_SAFE=SUCCESS')
    } finally {
      read.mockRestore()
    }
  })

  it('does not throw when destination storage cannot be written', () => {
    const write = vi.spyOn(
      Storage.prototype,
      'setItem',
    ).mockImplementation(() => {
      throw storageError()
    })

    try {
      expect(() => {
        saveDestination('/history')
      }).not.toThrow()

      console.info('AUTH_STORAGE_WRITE_SAFE=SUCCESS')
    } finally {
      write.mockRestore()
    }
  })

  it('does not throw when destination storage cannot be cleared', () => {
    const remove = vi.spyOn(
      Storage.prototype,
      'removeItem',
    ).mockImplementation(() => {
      throw storageError()
    })

    try {
      expect(() => {
        clearDestination()
      }).not.toThrow()

      console.info('AUTH_STORAGE_REMOVE_SAFE=SUCCESS')
    } finally {
      remove.mockRestore()
    }
  })

  it('initializes authentication even when storage cannot be accessed', async () => {
    vi.mocked(getSession).mockResolvedValue({
      authenticated: false,
    })

    const read = vi.spyOn(
      Storage.prototype,
      'getItem',
    ).mockImplementation(() => {
      throw storageError()
    })

    try {
      const view = renderHook(
        () => useAppSession(),
        { wrapper: Wrapper },
      )

      await waitFor(() => {
        expect(view.result.current.booting).toBe(false)
      })

      expect(view.result.current.user).toBeNull()

      expect(
        view.result.current.pendingPath,
      ).toBe('/reservations')

      console.info('AUTH_STORAGE_BOOTSTRAP_SAFE=SUCCESS')
    } finally {
      read.mockRestore()
    }
  })

  it('completes logout even when destination storage fails', async () => {
    const view = await setupAuthenticated()

    vi.mocked(logout).mockResolvedValue(undefined)

    const write = vi.spyOn(
      Storage.prototype,
      'setItem',
    ).mockImplementation(() => {
      throw storageError()
    })

    try {
      await act(async () => {
        await view.result.current.handleLogout()
      })

      expect(logout).toHaveBeenCalledTimes(1)
      expect(view.result.current.user).toBeNull()

      expect(
        view.result.current.location.pathname,
      ).toBe('/login')

      console.info('AUTH_STORAGE_LOGOUT_SAFE=SUCCESS')
    } finally {
      write.mockRestore()
    }
  })

  it('clears an expired session even when storage cannot be written', async () => {
    const view = await setupAuthenticated()

    const write = vi.spyOn(
      Storage.prototype,
      'setItem',
    ).mockImplementation(() => {
      throw storageError()
    })

    // Capture event-listener exceptions so a known
    // diagnostic failure does not become an unrelated
    // unhandled jsdom error.
    const errors: unknown[] = []

    function captureError(event: ErrorEvent) {
      errors.push(event.error)
      event.preventDefault()
    }

    window.addEventListener('error', captureError)

    try {
      act(() => {
        window.dispatchEvent(
          new Event(SESSION_EXPIRED_EVENT),
        )
      })

      expect(errors).toHaveLength(0)
      expect(view.result.current.user).toBeNull()

      expect(
        view.result.current.loginError,
      ).toContain('نشست شما منقضی شده است')

      console.info('AUTH_STORAGE_EXPIRATION_SAFE=SUCCESS')
    } finally {
      window.removeEventListener('error', captureError)
      write.mockRestore()
    }
  })
})


describe('Authentication without destination persistence', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    sessionStorage.clear()
    window.history.replaceState({}, '', '/history')
  })

  it('continues when the sessionStorage property itself throws', async () => {
    vi.mocked(getSession).mockResolvedValue({
      authenticated: false,
    })

    const accessor = vi.spyOn(
      window,
      'sessionStorage',
      'get',
    ).mockImplementation(() => {
      throw storageError()
    })

    try {
      expect(
        requestedDestination('/history'),
      ).toBe('/history')

      expect(() => {
        saveDestination('/history')
        clearDestination()
      }).not.toThrow()

      const view = renderHook(
        () => useAppSession(),
        { wrapper: Wrapper },
      )

      await waitFor(() => {
        expect(view.result.current.booting).toBe(false)
      })

      expect(view.result.current.user).toBeNull()

      expect(
        view.result.current.pendingPath,
      ).toBe('/reservations')

      console.info('AUTH_STORAGE_ACCESSOR_SAFE=SUCCESS')
    } finally {
      accessor.mockRestore()
    }
  })

  it('completes login when destination reads and removals fail', async () => {
    vi.mocked(getSession).mockResolvedValue({
      authenticated: false,
    })

    const view = renderHook(
      () => useAppSession(),
      { wrapper: Wrapper },
    )

    await waitFor(() => {
      expect(view.result.current.booting).toBe(false)
    })

    vi.mocked(login).mockResolvedValue(employee)

    const read = vi.spyOn(
      Storage.prototype,
      'getItem',
    ).mockImplementation(() => {
      throw storageError()
    })

    const remove = vi.spyOn(
      Storage.prototype,
      'removeItem',
    ).mockImplementation(() => {
      throw storageError()
    })

    try {
      await act(async () => {
        await view.result.current.handleLogin(
          '1001',
          'test-password',
        )
      })

      expect(login).toHaveBeenCalledTimes(1)
      expect(view.result.current.user).toEqual(employee)
      expect(view.result.current.loginError).toBe('')

      expect(
        view.result.current.location.pathname,
      ).toBe('/reservations')

      console.info('AUTH_STORAGE_LOGIN_SAFE=SUCCESS')
    } finally {
      read.mockRestore()
      remove.mockRestore()
    }
  })

  it('completes mandatory password change without destination storage', async () => {
    const requiredUser: User = {
      ...employee,
      must_change_password: true,
    }

    vi.mocked(getSession).mockResolvedValue(requiredUser)

    const view = renderHook(
      () => useAppSession(),
      { wrapper: Wrapper },
    )

    await waitFor(() => {
      expect(view.result.current.booting).toBe(false)
    })

    expect(view.result.current.user).toEqual(requiredUser)

    const read = vi.spyOn(
      Storage.prototype,
      'getItem',
    ).mockImplementation(() => {
      throw storageError()
    })

    const remove = vi.spyOn(
      Storage.prototype,
      'removeItem',
    ).mockImplementation(() => {
      throw storageError()
    })

    try {
      await act(async () => {
        await view.result.current.handlePasswordChanged(
          employee,
        )
      })

      expect(view.result.current.user).toEqual(employee)

      expect(
        view.result.current.user?.must_change_password,
      ).toBe(false)

      expect(
        view.result.current.location.pathname,
      ).toBe('/reservations')

      console.info('AUTH_STORAGE_PASSWORD_SAFE=SUCCESS')
    } finally {
      read.mockRestore()
      remove.mockRestore()
    }
  })

  it('continues when browser storage quota is exhausted', () => {
    const write = vi.spyOn(
      Storage.prototype,
      'setItem',
    ).mockImplementation(() => {
      throw new DOMException(
        'Storage quota exceeded',
        'QuotaExceededError',
      )
    })

    try {
      expect(() => {
        saveDestination('/history')
      }).not.toThrow()

      expect(
        requestedDestination('/profile'),
      ).toBe('/profile')

      console.info('AUTH_STORAGE_QUOTA_SAFE=SUCCESS')
    } finally {
      write.mockRestore()
    }
  })
})
