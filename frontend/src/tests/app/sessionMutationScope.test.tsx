import { StrictMode, useEffect } from 'react'
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import {
  createSessionMutationScope,
  useSessionMutationScope,
} from '@/app/sessionMutationScope'
import type {
  SessionMutationScope,
} from '@/app/sessionMutationScope'
import { SessionQueryProvider } from '@/app/sessionQueryProvider'

function CaptureScope({
  onScope,
}: {
  onScope: (scope: SessionMutationScope) => void
}) {
  const scope = useSessionMutationScope()

  useEffect(() => {
    onScope(scope)
  }, [scope, onScope])

  return null
}

describe('Session mutation lifecycle', () => {
  it('returns successful results during an active session', async () => {
    const scope = createSessionMutationScope()

    const operation = vi.fn(async () => 'saved')

    await expect(scope.run(operation)).resolves.toBe('saved')

    expect(operation).toHaveBeenCalledWith(scope.signal)
    expect(scope.isActive()).toBe(true)

    scope.close()
  })

  it('prevents new operations after session closure', async () => {
    const scope = createSessionMutationScope()
    const operation = vi.fn(async () => 'saved')

    scope.close()

    await expect(scope.run(operation)).rejects.toMatchObject({
      name: 'AbortError',
    })

    expect(operation).not.toHaveBeenCalled()
  })

  it('aborts an in-flight operation on session closure', async () => {
    const scope = createSessionMutationScope()
    const onAbort = vi.fn()

    const operation = scope.run((signal) =>
      new Promise<string>((_, reject) => {
        signal.addEventListener('abort', () => {
          onAbort()
          reject(signal.reason)
        }, { once: true })
      }),
    )

    const assertion = expect(operation).rejects.toMatchObject({
      name: 'AbortError',
    })

    scope.close()

    await assertion

    expect(onAbort).toHaveBeenCalledTimes(1)
    expect(scope.isActive()).toBe(false)
  })

  it('rejects late successful responses after session closure', async () => {
    const scope = createSessionMutationScope()

    let resolveResponse!: (value: string) => void

    const response = new Promise<string>((resolve) => {
      resolveResponse = resolve
    })

    const operation = scope.run(() => response)

    const assertion = expect(operation).rejects.toMatchObject({
      name: 'AbortError',
    })

    scope.close()

    // Simulate a transport that ignores cancellation.
    resolveResponse('late response')

    await assertion
  })

  it('preserves the active scope during StrictMode replay', async () => {
    const capture = vi.fn<(scope: SessionMutationScope) => void>()

    const view = render(
      <StrictMode>
        <SessionQueryProvider userId={1}>
          <CaptureScope onScope={capture} />
        </SessionQueryProvider>
      </StrictMode>,
    )

    const scope = capture.mock.calls[0][0]

    await Promise.resolve()

    expect(scope.isActive()).toBe(true)

    view.unmount()

    await waitFor(() => {
      expect(scope.isActive()).toBe(false)
    })
  })

  it('closes the old mutation scope when the user changes', async () => {
    const capture = vi.fn<(scope: SessionMutationScope) => void>()

    const view = render(
      <SessionQueryProvider userId={1}>
        <CaptureScope onScope={capture} />
      </SessionQueryProvider>,
    )

    const first = capture.mock.calls[0][0]

    view.rerender(
      <SessionQueryProvider userId={2}>
        <CaptureScope onScope={capture} />
      </SessionQueryProvider>,
    )

    const second = capture.mock.calls[1][0]

    expect(second).not.toBe(first)
    expect(second.isActive()).toBe(true)

    await waitFor(() => {
      expect(first.isActive()).toBe(false)
    })

    view.unmount()
  })
})
