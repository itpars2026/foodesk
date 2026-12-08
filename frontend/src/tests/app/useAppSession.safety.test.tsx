import { deferred } from '@tests/support/deferred'
import { changePassword } from '@/api/endpoints'
import { StrictMode } from 'react'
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

import * as client from '@/api/client'

import {
  getSession,
  login,
  logout,
} from '@/api/endpoints'

import { useAppSession } from '@/app/useAppSession'

vi.mock('@/api/endpoints', () => ({
  changePassword: vi.fn(),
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

const secondEmployee: User = {
  ...employee,
  id: 2,
  username: '1002',
}


function Wrapper({
  children,
}: {
  children: ReactNode
}) {
  return (
    <MemoryRouter initialEntries={['/history']}>
      {children}
    </MemoryRouter>
  )
}

function StrictWrapper({
  children,
}: {
  children: ReactNode
}) {
  return (
    <StrictMode>
      <Wrapper>{children}</Wrapper>
    </StrictMode>
  )
}

async function setup(initialUser: User | null) {
  vi.mocked(getSession).mockResolvedValue(
    initialUser ?? { authenticated: false },
  )

  const view = renderHook(
    () => useAppSession(),
    { wrapper: Wrapper },
  )

  await waitFor(() => {
    expect(view.result.current.booting).toBe(false)
  })

  expect(view.result.current.user).toEqual(initialUser)

  return view
}

function expireSession() {
  window.dispatchEvent(
    new Event(client.SESSION_EXPIRED_EVENT),
  )
}

describe('Application authentication concurrency', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    sessionStorage.clear()
    window.history.replaceState({}, '', '/history')
  })

  it('blocks duplicate login before React rerenders', async () => {
    const view = await setup(null)

    const response = deferred<User>()

    vi.mocked(login).mockReturnValue(response.promise)

    let first!: Promise<void>
    let second!: Promise<void>

    act(() => {
      const submit = view.result.current.handleLogin

      first = submit('1001', 'test-password')
      second = submit('1001', 'test-password')
    })

    await act(async () => {
      response.resolve(employee)
      await Promise.all([first, second])
    })

    expect(login).toHaveBeenCalledTimes(1)

    expect(view.result.current.user).toEqual(employee)

    console.info('AUTH_DUPLICATE_LOGIN_BLOCKED=SUCCESS')
  })

  it('blocks duplicate logout before React rerenders', async () => {
    const view = await setup(employee)

    const response = deferred<void>()

    vi.mocked(logout).mockReturnValue(response.promise)

    let first!: Promise<void>
    let second!: Promise<void>

    act(() => {
      const submit = view.result.current.handleLogout

      first = submit()
      second = submit()
    })

    await act(async () => {
      response.resolve(undefined)
      await Promise.all([first, second])
    })

    expect(logout).toHaveBeenCalledTimes(1)

    expect(view.result.current.user).toBeNull()

    console.info('AUTH_DUPLICATE_LOGOUT_BLOCKED=SUCCESS')
  })

  it('rejects a pending login response after session invalidation', async () => {
    const view = await setup(null)

    const response = deferred<User>()

    vi.mocked(login).mockReturnValue(response.promise)

    let operation!: Promise<void>

    act(() => {
      operation = view.result.current.handleLogin(
        '1001',
        'test-password',
      )
    })

    act(() => {
      expireSession()
    })

    await act(async () => {
      response.resolve(employee)
      await operation
    })

    expect(view.result.current.user).toBeNull()

    expect(
      view.result.current.loginError,
    ).toContain('نشست شما منقضی شده است')

    console.info('AUTH_LATE_LOGIN_REJECTED=SUCCESS')
  })

  it('serializes login after an invalidated pending logout', async () => {
    const view = await setup(employee)

    const response = deferred<void>()

    vi.mocked(logout).mockReturnValueOnce(response.promise)
    vi.mocked(login).mockResolvedValueOnce(secondEmployee)

    let pending!: Promise<void>

    act(() => {
      pending = view.result.current.handleLogout()
    })

    expect(logout).toHaveBeenCalledTimes(1)

    act(() => {
      expireSession()
    })

    expect(view.result.current.user).toBeNull()

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(login).not.toHaveBeenCalled()
    expect(view.result.current.user).toBeNull()

    expect(
      view.result.current.loginError,
    ).toContain('عملیات قبلی حساب')

    await act(async () => {
      response.resolve(undefined)
      await pending
    })

    expect(view.result.current.user).toBeNull()

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(login).toHaveBeenCalledTimes(1)
    expect(view.result.current.user).toEqual(secondEmployee)
    expect(view.result.current.loginError).toBe('')

    console.info('AUTH_LATE_LOGOUT_REJECTED=SUCCESS')
    console.info('AUTH_LOGOUT_LOGIN_SERIALIZED=SUCCESS')
  })

  it('deduplicates the initial session request during StrictMode replay', async () => {
    const response = deferred<User>()

    vi.mocked(getSession).mockReturnValue(response.promise)

    const view = renderHook(
      () => useAppSession(),
      { wrapper: StrictWrapper },
    )

    await act(async () => {
      response.resolve(employee)
    })

    await waitFor(() => {
      expect(view.result.current.booting).toBe(false)
    })

    expect(getSession).toHaveBeenCalledTimes(1)

    expect(view.result.current.user).toEqual(employee)

    console.info('AUTH_BOOTSTRAP_DEDUPLICATED=SUCCESS')
  })

  it('does not advance the API session after the login hook unmounts', async () => {
    const view = await setup(null)

    const response = deferred<User>()

    vi.mocked(login).mockReturnValue(response.promise)

    const advance = vi.spyOn(
      client,
      'advanceApiSessionGeneration',
    )

    let operation!: Promise<void>

    act(() => {
      operation = view.result.current.handleLogin(
        '1001',
        'test-password',
      )
    })

    view.unmount()

    try {
      await act(async () => {
        response.resolve(employee)
        await operation
      })

      expect(advance).not.toHaveBeenCalled()

      console.info('AUTH_UNMOUNTED_LOGIN_REJECTED=SUCCESS')
    } finally {
      advance.mockRestore()
    }
  })
})


describe('Authentication operation recovery', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    sessionStorage.clear()
    window.history.replaceState({}, '', '/history')
  })

  it('releases the login lock after a rejected request', async () => {
    const view = await setup(null)

    vi.mocked(login)
      .mockRejectedValueOnce(new Error('Login failed'))
      .mockResolvedValueOnce(employee)

    await act(async () => {
      await view.result.current.handleLogin(
        '1001',
        'wrong-password',
      )
    })

    expect(view.result.current.user).toBeNull()
    expect(view.result.current.loginError).not.toBe('')

    await act(async () => {
      await view.result.current.handleLogin(
        '1001',
        'correct-password',
      )
    })

    expect(login).toHaveBeenCalledTimes(2)
    expect(view.result.current.user).toEqual(employee)
    expect(view.result.current.loginError).toBe('')

    console.info('AUTH_LOGIN_LOCK_RECOVERY=SUCCESS')
  })

  it('preserves the current session and releases the logout lock after failure', async () => {
    const view = await setup(employee)

    vi.mocked(logout)
      .mockRejectedValueOnce(new Error('Logout failed'))
      .mockResolvedValueOnce(undefined)

    await act(async () => {
      await view.result.current.handleLogout()
    })

    expect(view.result.current.user).toEqual(employee)
    expect(view.result.current.logoutError).not.toBe('')

    await act(async () => {
      await view.result.current.handleLogout()
    })

    expect(logout).toHaveBeenCalledTimes(2)
    expect(view.result.current.user).toBeNull()

    console.info('AUTH_LOGOUT_LOCK_RECOVERY=SUCCESS')
  })

  it('does not publish an old login error after session invalidation', async () => {
    const view = await setup(null)

    let reject!: (error: Error) => void

    const pending = new Promise<User>((_, fail) => {
      reject = fail
    })

    vi.mocked(login).mockReturnValueOnce(pending)

    let operation!: Promise<void>

    act(() => {
      operation = view.result.current.handleLogin(
        '1001',
        'test-password',
      )
    })

    act(() => {
      expireSession()
    })

    const expirationMessage = view.result.current.loginError

    await act(async () => {
      reject(new Error('Old login error'))
      await operation
    })

    expect(view.result.current.user).toBeNull()
    expect(expirationMessage).not.toBe('')
    expect(view.result.current.loginError).toBe(expirationMessage)

    vi.mocked(login).mockResolvedValueOnce(secondEmployee)

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(view.result.current.user).toEqual(secondEmployee)

    console.info('AUTH_STALE_LOGIN_ERROR_REJECTED=SUCCESS')
  })

  it('releases the invalidated logout lock after rejection', async () => {
    const view = await setup(employee)

    let reject!: (reason: Error) => void

    const response = new Promise<void>((_, fail) => {
      reject = fail
    })

    vi.mocked(logout).mockReturnValueOnce(response)
    vi.mocked(login).mockResolvedValueOnce(secondEmployee)

    let pending!: Promise<void>

    act(() => {
      pending = view.result.current.handleLogout()
    })

    expect(logout).toHaveBeenCalledTimes(1)

    act(() => {
      expireSession()
    })

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(login).not.toHaveBeenCalled()
    expect(view.result.current.user).toBeNull()

    await act(async () => {
      reject(new Error('Old logout failed'))
      await pending
    })

    expect(view.result.current.logoutError).toBe('')
    expect(view.result.current.user).toBeNull()

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(login).toHaveBeenCalledTimes(1)
    expect(view.result.current.user).toEqual(secondEmployee)
    expect(view.result.current.loginError).toBe('')

    console.info('AUTH_STALE_LOGOUT_ERROR_REJECTED=SUCCESS')
    console.info('AUTH_INVALIDATED_LOCK_RECOVERY=SUCCESS')
  })
})


describe('Mandatory password completion safety', () => {
  const requiredUser: User = {
    ...employee,
    must_change_password: true,
  }

  beforeEach(() => {
    vi.resetAllMocks()
    sessionStorage.clear()
    window.history.replaceState({}, '', '/history')
  })

  it('accepts a valid password completion for the active user', async () => {
    const view = await setup(requiredUser)

    const advance = vi.spyOn(
      client,
      'advanceApiSessionGeneration',
    )

    try {
      await act(async () => {
        await view.result.current.handlePasswordChanged(employee)
      })

      expect(view.result.current.user).toEqual(employee)
      expect(view.result.current.location.pathname).toBe('/history')
      expect(advance).toHaveBeenCalledTimes(1)

      console.info('AUTH_PASSWORD_COMPLETION_VALID=SUCCESS')
    } finally {
      advance.mockRestore()
    }
  })

  it('rejects password completion after session expiration', async () => {
    const view = await setup(requiredUser)

    const complete = view.result.current.handlePasswordChanged

    act(() => {
      expireSession()
    })

    expect(view.result.current.user).toBeNull()

    const advance = vi.spyOn(
      client,
      'advanceApiSessionGeneration',
    )

    try {
      await act(async () => {
        await complete(employee)
      })

      expect(view.result.current.user).toBeNull()
      expect(advance).not.toHaveBeenCalled()

      expect(
        view.result.current.loginError,
      ).toContain('نشست شما منقضی شده است')

      console.info('AUTH_EXPIRED_PASSWORD_COMPLETION_BLOCKED=SUCCESS')
    } finally {
      advance.mockRestore()
    }
  })

  it('does not replace a newer user with an old password completion', async () => {
    const view = await setup(requiredUser)

    const complete = view.result.current.handlePasswordChanged

    act(() => {
      expireSession()
    })

    vi.mocked(login).mockResolvedValueOnce(secondEmployee)

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(view.result.current.user).toEqual(secondEmployee)

    const advance = vi.spyOn(
      client,
      'advanceApiSessionGeneration',
    )

    try {
      await act(async () => {
        await complete(employee)
      })

      expect(view.result.current.user).toEqual(secondEmployee)
      expect(advance).not.toHaveBeenCalled()

      console.info('AUTH_STALE_PASSWORD_COMPLETION_BLOCKED=SUCCESS')
    } finally {
      advance.mockRestore()
    }
  })

  it('accepts a password completion only once', async () => {
    const view = await setup(requiredUser)

    const complete = view.result.current.handlePasswordChanged

    const advance = vi.spyOn(
      client,
      'advanceApiSessionGeneration',
    )

    try {
      await act(async () => {
        await Promise.all([
          complete(employee),
          complete(employee),
        ])
      })

      expect(view.result.current.user).toEqual(employee)
      expect(advance).toHaveBeenCalledTimes(1)

      console.info('AUTH_DUPLICATE_PASSWORD_COMPLETION_BLOCKED=SUCCESS')
    } finally {
      advance.mockRestore()
    }
  })

  it('rejects password completion after unmount', async () => {
    const view = await setup(requiredUser)

    const complete = view.result.current.handlePasswordChanged

    view.unmount()

    const advance = vi.spyOn(
      client,
      'advanceApiSessionGeneration',
    )

    try {
      await act(async () => {
        await complete(employee)
      })

      expect(advance).not.toHaveBeenCalled()

      console.info('AUTH_UNMOUNTED_PASSWORD_COMPLETION_BLOCKED=SUCCESS')
    } finally {
      advance.mockRestore()
    }
  })
})


describe('Mandatory password session identity', () => {
  const requiredUser: User = {
    ...employee,
    must_change_password: true,
  }

  beforeEach(() => {
    vi.resetAllMocks()
    sessionStorage.clear()
    window.history.replaceState({}, '', '/history')
  })

  it('rejects an old password callback after the same user logs in again', async () => {
    const view = await setup(requiredUser)

    const oldCompletion =
      view.result.current.handlePasswordChanged

    act(() => {
      expireSession()
    })

    vi.mocked(login).mockResolvedValueOnce(requiredUser)

    await act(async () => {
      await view.result.current.handleLogin(
        '1001',
        'test-password',
      )
    })

    expect(view.result.current.user).toEqual(requiredUser)

    const currentCompletion =
      view.result.current.handlePasswordChanged

    const advance = vi.spyOn(
      client,
      'advanceApiSessionGeneration',
    )

    try {
      await act(async () => {
        await oldCompletion(employee)
      })

      expect(view.result.current.user).toEqual(requiredUser)
      expect(advance).not.toHaveBeenCalled()

      await act(async () => {
        await currentCompletion(employee)
      })

      expect(view.result.current.user).toEqual(employee)
      expect(advance).toHaveBeenCalledTimes(1)

      console.info('AUTH_SAME_USER_SESSION_ISOLATION=SUCCESS')
    } finally {
      advance.mockRestore()
    }
  })

  it('rejects a password response belonging to a different user', async () => {
    const view = await setup(requiredUser)

    const advance = vi.spyOn(
      client,
      'advanceApiSessionGeneration',
    )

    try {
      await act(async () => {
        await view.result.current.handlePasswordChanged(
          secondEmployee,
        )
      })

      expect(view.result.current.user).toEqual(requiredUser)
      expect(advance).not.toHaveBeenCalled()

      console.info('AUTH_PASSWORD_USER_MISMATCH_BLOCKED=SUCCESS')
    } finally {
      advance.mockRestore()
    }
  })

  it('does not complete authentication while password change is still required', async () => {
    const view = await setup(requiredUser)

    const advance = vi.spyOn(
      client,
      'advanceApiSessionGeneration',
    )

    try {
      await act(async () => {
        await view.result.current.handlePasswordChanged(
          requiredUser,
        )
      })

      expect(view.result.current.user).toEqual(requiredUser)
      expect(advance).not.toHaveBeenCalled()

      console.info('AUTH_PASSWORD_REQUIREMENT_PRESERVED=SUCCESS')
    } finally {
      advance.mockRestore()
    }
  })
})


describe('Stale authentication handler protection', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    sessionStorage.clear()
    window.history.replaceState({}, '', '/history')
  })

  it('rejects an old login handler after authentication succeeds', async () => {
    const view = await setup(null)

    const oldLogin = view.result.current.handleLogin

    vi.mocked(login).mockResolvedValueOnce(employee)

    await act(async () => {
      await oldLogin('1001', 'test-password')
    })

    expect(view.result.current.user).toEqual(employee)

    vi.mocked(login).mockResolvedValueOnce(secondEmployee)

    await act(async () => {
      await oldLogin('1002', 'another-password')
    })

    expect(login).toHaveBeenCalledTimes(1)
    expect(view.result.current.user).toEqual(employee)

    console.info('AUTH_STALE_LOGIN_HANDLER_BLOCKED=SUCCESS')
  })

  it('rejects a logout handler belonging to a previous user', async () => {
    const view = await setup(employee)

    const oldLogout = view.result.current.handleLogout

    act(() => {
      expireSession()
    })

    vi.mocked(login).mockResolvedValueOnce(secondEmployee)

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(view.result.current.user).toEqual(secondEmployee)

    vi.mocked(logout).mockResolvedValue(undefined)

    await act(async () => {
      await oldLogout()
    })

    expect(logout).not.toHaveBeenCalled()
    expect(view.result.current.user).toEqual(secondEmployee)

    console.info('AUTH_STALE_LOGOUT_HANDLER_BLOCKED=SUCCESS')
  })

  it('rejects an old logout handler after the same user logs in again', async () => {
    const view = await setup(employee)

    const oldLogout = view.result.current.handleLogout

    act(() => {
      expireSession()
    })

    vi.mocked(login).mockResolvedValueOnce(employee)

    await act(async () => {
      await view.result.current.handleLogin(
        '1001',
        'test-password',
      )
    })

    expect(view.result.current.user).toEqual(employee)

    vi.mocked(logout).mockResolvedValue(undefined)

    await act(async () => {
      await oldLogout()
    })

    expect(logout).not.toHaveBeenCalled()
    expect(view.result.current.user).toEqual(employee)

    await act(async () => {
      await view.result.current.handleLogout()
    })

    expect(logout).toHaveBeenCalledTimes(1)
    expect(view.result.current.user).toBeNull()

    console.info('AUTH_SAME_USER_STALE_LOGOUT_BLOCKED=SUCCESS')
  })

  it('rejects an old login handler after session expiration', async () => {
    const view = await setup(null)

    const oldLogin = view.result.current.handleLogin

    act(() => {
      expireSession()
    })

    vi.mocked(login).mockResolvedValue(employee)

    await act(async () => {
      await oldLogin('1001', 'test-password')
    })

    expect(login).not.toHaveBeenCalled()
    expect(view.result.current.user).toBeNull()

    await act(async () => {
      await view.result.current.handleLogin(
        '1001',
        'test-password',
      )
    })

    expect(login).toHaveBeenCalledTimes(1)
    expect(view.result.current.user).toEqual(employee)

    console.info('AUTH_EXPIRED_LOGIN_HANDLER_BLOCKED=SUCCESS')
  })

  it('rejects a consumed login handler after a complete login and logout cycle', async () => {
    const view = await setup(null)

    const oldLogin = view.result.current.handleLogin

    vi.mocked(login).mockResolvedValue(employee)
    vi.mocked(logout).mockResolvedValue(undefined)

    await act(async () => {
      await oldLogin('1001', 'test-password')
    })

    expect(view.result.current.user).toEqual(employee)

    await act(async () => {
      await view.result.current.handleLogout()
    })

    expect(view.result.current.user).toBeNull()

    await act(async () => {
      await oldLogin('1001', 'test-password')
    })

    expect(login).toHaveBeenCalledTimes(1)
    expect(view.result.current.user).toBeNull()

    console.info('AUTH_CONSUMED_LOGIN_HANDLER_BLOCKED=SUCCESS')
  })
})


describe('Authentication HTTP operation serialization', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    sessionStorage.clear()
    window.history.replaceState({}, '', '/history')
  })

  it('blocks new login until an invalidated login settles', async () => {
    const view = await setup(null)
    const response = deferred<User>()

    vi.mocked(login)
      .mockReturnValueOnce(response.promise)
      .mockResolvedValueOnce(secondEmployee)

    let pending!: Promise<void>

    act(() => {
      pending = view.result.current.handleLogin(
        '1001',
        'test-password',
      )
    })

    act(() => {
      expireSession()
    })

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(login).toHaveBeenCalledTimes(1)
    expect(view.result.current.user).toBeNull()

    await act(async () => {
      response.resolve(employee)
      await pending
    })

    expect(view.result.current.user).toBeNull()

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(login).toHaveBeenCalledTimes(2)
    expect(view.result.current.user).toEqual(secondEmployee)

    console.info('AUTH_INVALIDATED_LOGIN_SERIALIZED=SUCCESS')
  })
})


describe('Mandatory password HTTP serialization', () => {
  const requiredUser: User = {
    ...employee,
    must_change_password: true,
  }

  beforeEach(() => {
    vi.resetAllMocks()
    sessionStorage.clear()
    window.history.replaceState({}, '', '/history')
  })

  it('blocks login until an expired password request settles', async () => {
    const view = await setup(requiredUser)
    const response = deferred<User>()

    vi.mocked(changePassword)
      .mockReturnValueOnce(response.promise)

    vi.mocked(login)
      .mockResolvedValueOnce(secondEmployee)

    let pending!: Promise<User | null>

    act(() => {
      pending = view.result.current.requestPasswordChange(
        'old-password',
        'new-password-123',
        'new-password-123',
      )
    })

    expect(changePassword).toHaveBeenCalledTimes(1)

    act(() => {
      expireSession()
    })

    expect(view.result.current.user).toBeNull()

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(login).not.toHaveBeenCalled()

    expect(
      view.result.current.loginError,
    ).toContain('عملیات قبلی حساب')

    await act(async () => {
      response.resolve(employee)
      expect(await pending).toBeNull()
    })

    expect(view.result.current.user).toBeNull()

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(login).toHaveBeenCalledTimes(1)
    expect(view.result.current.user).toEqual(secondEmployee)

    console.info('AUTH_PASSWORD_LOGIN_SERIALIZED=SUCCESS')
  })

  it('releases the password lock after an invalidated request rejects', async () => {
    const view = await setup(requiredUser)

    let reject!: (reason: Error) => void

    const response = new Promise<User>((_, fail) => {
      reject = fail
    })

    vi.mocked(changePassword)
      .mockReturnValueOnce(response)

    vi.mocked(login)
      .mockResolvedValueOnce(secondEmployee)

    let pending!: Promise<User | null>

    act(() => {
      pending = view.result.current.requestPasswordChange(
        'old-password',
        'new-password-123',
        'new-password-123',
      )
    })

    act(() => {
      expireSession()
    })

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(login).not.toHaveBeenCalled()

    await act(async () => {
      reject(new Error('Invalidated password request'))
      expect(await pending).toBeNull()
    })

    await act(async () => {
      await view.result.current.handleLogin(
        '1002',
        'test-password',
      )
    })

    expect(login).toHaveBeenCalledTimes(1)
    expect(view.result.current.user).toEqual(secondEmployee)

    console.info('AUTH_PASSWORD_INVALIDATED_LOCK_RECOVERY=SUCCESS')
  })

  it('blocks duplicate password requests at the application level', async () => {
    const view = await setup(requiredUser)
    const response = deferred<User>()

    vi.mocked(changePassword)
      .mockReturnValueOnce(response.promise)

    const request = view.result.current.requestPasswordChange

    let first!: Promise<User | null>
    let duplicate!: Promise<User | null>

    act(() => {
      first = request(
        'old-password',
        'new-password-123',
        'new-password-123',
      )

      duplicate = request(
        'old-password',
        'new-password-123',
        'new-password-123',
      )
    })

    expect(changePassword).toHaveBeenCalledTimes(1)
    expect(await duplicate).toBeNull()

    await act(async () => {
      response.resolve(employee)

      const session = await first

      expect(session).toEqual(employee)

      if (session) {
        await view.result.current.handlePasswordChanged(
          session,
        )
      }
    })

    expect(view.result.current.user).toEqual(employee)

    expect(changePassword).toHaveBeenCalledExactlyOnceWith(
      'old-password',
      'new-password-123',
      'new-password-123',
    )

    console.info('AUTH_PASSWORD_ROOT_DUPLICATE_BLOCKED=SUCCESS')
  })

  it('preserves active password errors and permits retry', async () => {
    const view = await setup(requiredUser)

    vi.mocked(changePassword)
      .mockRejectedValueOnce(new Error('Password rejected'))
      .mockResolvedValueOnce(employee)

    await act(async () => {
      await expect(
        view.result.current.requestPasswordChange(
          'old-password',
          'new-password-123',
          'new-password-123',
        ),
      ).rejects.toThrow('Password rejected')
    })

    expect(view.result.current.user).toEqual(requiredUser)

    await act(async () => {
      const session =
        await view.result.current.requestPasswordChange(
          'old-password',
          'new-password-123',
          'new-password-123',
        )

      expect(session).toEqual(employee)

      if (session) {
        await view.result.current.handlePasswordChanged(
          session,
        )
      }
    })

    expect(changePassword).toHaveBeenCalledTimes(2)
    expect(view.result.current.user).toEqual(employee)

    console.info('AUTH_PASSWORD_ROOT_RETRY_RECOVERY=SUCCESS')
  })
})
