import { deferred } from '@tests/support/deferred'
import type { FormEvent } from 'react'

import {
  act,
  renderHook,
} from '@testing-library/react'

import {
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { useLoginForm } from '@/features/auth/hooks/useLoginForm'


function submitEvent() {
  return {
    preventDefault: vi.fn(),
  } as unknown as FormEvent<HTMLFormElement>
}

function setup(
  onSubmit = vi.fn<
    (username: string, password: string) => Promise<void>
  >().mockResolvedValue(undefined),
  initialError = '',
) {
  const view = renderHook(
    () => useLoginForm(initialError, onSubmit),
  )

  act(() => {
    view.result.current.setUsername('1001')
    view.result.current.setPassword('test-password')
  })

  return { ...view, onSubmit }
}

describe('Login form submission safety', () => {
  it('blocks duplicate submissions in the same tick', async () => {
    const response = deferred()
    const view = setup()

    view.onSubmit.mockReturnValueOnce(response.promise)

    const submit = view.result.current.submit

    let first!: Promise<void>
    let duplicate!: Promise<void>

    act(() => {
      first = submit(submitEvent())
      duplicate = submit(submitEvent())
    })

    expect(view.onSubmit).toHaveBeenCalledTimes(1)
    expect(view.result.current.busy).toBe(true)

    await act(async () => {
      response.resolve()
      await Promise.all([first, duplicate])
    })

    expect(view.result.current.busy).toBe(false)

    console.info('LOGIN_FORM_DUPLICATE_BLOCKED=SUCCESS')
  })

  it('trims usernames without modifying passwords', async () => {
    const view = setup()

    act(() => {
      view.result.current.setUsername('  1001  ')
      view.result.current.setPassword('  secret  ')
    })

    await act(async () => {
      await view.result.current.submit(submitEvent())
    })

    expect(view.onSubmit).toHaveBeenCalledExactlyOnceWith(
      '1001',
      '  secret  ',
    )

    console.info('LOGIN_FORM_CREDENTIAL_CONTRACT=SUCCESS')
  })

  it('rejects whitespace-only usernames', async () => {
    const view = setup()

    act(() => {
      view.result.current.setUsername('   ')
    })

    await act(async () => {
      await view.result.current.submit(submitEvent())
    })

    expect(view.onSubmit).not.toHaveBeenCalled()
    expect(view.result.current.displayedError).not.toBe('')
    expect(view.result.current.busy).toBe(false)

    console.info('LOGIN_FORM_EMPTY_USERNAME_BLOCKED=SUCCESS')
  })

  it('rejects an empty password', async () => {
    const view = setup()

    act(() => {
      view.result.current.setPassword('')
    })

    await act(async () => {
      await view.result.current.submit(submitEvent())
    })

    expect(view.onSubmit).not.toHaveBeenCalled()
    expect(view.result.current.displayedError).not.toBe('')

    console.info('LOGIN_FORM_EMPTY_PASSWORD_BLOCKED=SUCCESS')
  })

  it('preserves credentials and permits retry after failure', async () => {
    const view = setup()

    view.onSubmit.mockRejectedValueOnce(
      new Error('Login failed'),
    )

    await act(async () => {
      await view.result.current.submit(submitEvent())
    })

    expect(view.result.current.displayedError).not.toBe('')
    expect(view.result.current.busy).toBe(false)
    expect(view.result.current.username).toBe('1001')
    expect(view.result.current.password).toBe('test-password')

    await act(async () => {
      await view.result.current.submit(submitEvent())
    })

    expect(view.onSubmit).toHaveBeenCalledTimes(2)
    expect(view.result.current.displayedError).toBe('')
    expect(view.result.current.busy).toBe(false)

    console.info('LOGIN_FORM_RETRY_RECOVERY=SUCCESS')
  })

  it('blocks new submissions after unmount', async () => {
    const view = setup()
    const submit = view.result.current.submit

    view.unmount()

    await submit(submitEvent())

    expect(view.onSubmit).not.toHaveBeenCalled()

    console.info('LOGIN_FORM_UNMOUNTED_SUBMISSION_BLOCKED=SUCCESS')
  })

  it('does not expose an error from a completed unmounted form', async () => {
    const view = setup()
    const response = deferred()

    view.onSubmit.mockReturnValueOnce(response.promise)

    let pending!: Promise<void>

    act(() => {
      pending = view.result.current.submit(submitEvent())
    })

    expect(view.result.current.busy).toBe(true)

    view.unmount()

    await act(async () => {
      response.reject(new Error('Late login failure'))
      await pending
    })

    expect(view.result.current.displayedError).toBe('')
    expect(view.onSubmit).toHaveBeenCalledTimes(1)

    console.info('LOGIN_FORM_UNMOUNTED_ERROR_SAFE=SUCCESS')
  })

  it('preserves authentication errors provided by App', () => {
    const view = setup(
      undefined,
      'نشست شما منقضی شده است',
    )

    expect(view.result.current.displayedError).toBe(
      'نشست شما منقضی شده است',
    )

    console.info('LOGIN_FORM_PARENT_ERROR_PRESERVED=SUCCESS')
  })

  it('toggles password visibility without changing credentials', () => {
    const view = setup()

    expect(view.result.current.showPassword).toBe(false)

    act(() => {
      view.result.current.setShowPassword(true)
    })

    expect(view.result.current.showPassword).toBe(true)

    act(() => {
      view.result.current.setShowPassword(false)
    })

    expect(view.result.current.showPassword).toBe(false)
    expect(view.result.current.password).toBe('test-password')

    console.info('LOGIN_FORM_VISIBILITY_PRESERVED=SUCCESS')
  })

  it('supports root StrictMode effect replay', async () => {
    const onSubmit = vi.fn<
      (username: string, password: string) => Promise<void>
    >().mockResolvedValue(undefined)

    const view = renderHook(
      () => useLoginForm('', onSubmit),
      { reactStrictMode: true },
    )

    act(() => {
      view.result.current.setUsername('1001')
      view.result.current.setPassword('test-password')
    })

    await act(async () => {
      await view.result.current.submit(submitEvent())
    })

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(view.result.current.busy).toBe(false)

    console.info('LOGIN_FORM_STRICT_MODE_SAFE=SUCCESS')
  })
})
