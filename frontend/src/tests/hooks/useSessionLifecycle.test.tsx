import { StrictMode } from 'react'

import {
  renderHook,
} from '@testing-library/react'

import type { ReactNode } from 'react'

import {
  describe,
  expect,
  it,
} from 'vitest'

import {
  createSessionMutationScope,
  SessionMutationContext,
} from '@/app/sessionMutationScope'

import {
  useSessionLifecycle,
} from '@/hooks/useSessionLifecycle'

function setup(strict = false) {
  const scope = createSessionMutationScope()

  function Wrapper({
    children,
  }: {
    children: ReactNode
  }) {
    const content = (
      <SessionMutationContext.Provider value={scope}>
        {children}
      </SessionMutationContext.Provider>
    )

    return strict
      ? <StrictMode>{content}</StrictMode>
      : content
  }

  return {
    scope,
    ...renderHook(
      () => useSessionLifecycle(),
      { wrapper: Wrapper },
    ),
  }
}

describe('Shared session lifecycle', () => {
  it('allows UI publication while mounted and active', () => {
    const { result, scope } = setup()

    expect(result.current.scope).toBe(scope)
    expect(result.current.canUpdateUI()).toBe(true)

    console.info('LIFECYCLE_ACTIVE_SESSION=SUCCESS')
  })

  it('blocks UI publication after session closure', () => {
    const { result, scope } = setup()

    const canUpdateUI = result.current.canUpdateUI

    expect(canUpdateUI()).toBe(true)

    scope.close()

    expect(canUpdateUI()).toBe(false)

    console.info('LIFECYCLE_CLOSED_SESSION=SUCCESS')
  })

  it('blocks stale callbacks after unmount without closing the session', () => {
    const { result, unmount, scope } = setup()

    const canUpdateUI = result.current.canUpdateUI

    expect(canUpdateUI()).toBe(true)

    unmount()

    expect(canUpdateUI()).toBe(false)
    expect(scope.isActive()).toBe(true)

    console.info('LIFECYCLE_UNMOUNT_ISOLATION=SUCCESS')
  })

  it('remains active after StrictMode effect replay', () => {
    const { result, scope, unmount } = setup(true)

    expect(result.current.canUpdateUI()).toBe(true)
    expect(scope.isActive()).toBe(true)

    const canUpdateUI = result.current.canUpdateUI

    unmount()

    expect(canUpdateUI()).toBe(false)
    expect(scope.isActive()).toBe(true)

    console.info('LIFECYCLE_STRICT_MODE=SUCCESS')
  })

  it('isolates independent authenticated sessions', () => {
    const first = setup()
    const second = setup()

    expect(first.result.current.canUpdateUI()).toBe(true)
    expect(second.result.current.canUpdateUI()).toBe(true)

    first.scope.close()

    expect(first.result.current.canUpdateUI()).toBe(false)
    expect(second.result.current.canUpdateUI()).toBe(true)

    console.info('LIFECYCLE_SESSION_ISOLATION=SUCCESS')
  })
})
