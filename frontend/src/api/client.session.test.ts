import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import {
  api,
  advanceApiSessionGeneration,
  RESERVATIONS_CHANGED_EVENT,
  SESSION_EXPIRED_EVENT,
} from './client'
import { server } from '../test/server'

function deferred() {
  let resolve!: () => void

  const promise = new Promise<void>((complete) => {
    resolve = complete
  })

  return { promise, resolve }
}

describe('API session generation safety', () => {
  it('does not publish a reservation event from an old session', async () => {
    const started = deferred()
    const response = deferred()
    const listener = vi.fn()

    server.use(
      http.post('*/api/v1/reservations', async () => {
        started.resolve()
        await response.promise

        return HttpResponse.json([], { status: 201 })
      }),
    )

    window.addEventListener(
      RESERVATIONS_CHANGED_EVENT,
      listener,
    )

    try {
      const request = api('/reservations', {
        method: 'POST',
        body: '{}',
      })

      await started.promise

      advanceApiSessionGeneration()
      response.resolve()

      await request

      expect(listener).not.toHaveBeenCalled()
    } finally {
      response.resolve()

      window.removeEventListener(
        RESERVATIONS_CHANGED_EVENT,
        listener,
      )
    }
  })

  it('publishes the reservation event during the current session', async () => {
    const listener = vi.fn()

    server.use(
      http.post('*/api/v1/reservations', () =>
        HttpResponse.json([], { status: 201 }),
      ),
    )

    window.addEventListener(
      RESERVATIONS_CHANGED_EVENT,
      listener,
    )

    try {
      await api('/reservations', {
        method: 'POST',
        body: '{}',
      })

      expect(listener).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener(
        RESERVATIONS_CHANGED_EVENT,
        listener,
      )
    }
  })

  it('does not verify a stale authentication error in a new session', async () => {
    const started = deferred()
    const response = deferred()

    const listener = vi.fn()
    let verificationRequests = 0

    server.use(
      http.get('*/api/v1/private-probe', async () => {
        started.resolve()
        await response.promise

        return HttpResponse.json(
          { detail: 'Authentication required' },
          { status: 403 },
        )
      }),

      http.get('*/api/v1/auth/session', () => {
        verificationRequests += 1

        return HttpResponse.json({
          authenticated: false,
        })
      }),
    )

    window.addEventListener(
      SESSION_EXPIRED_EVENT,
      listener,
    )

    try {
      const request = api('/private-probe')

      const assertion = expect(request).rejects.toMatchObject({
        status: 403,
      })

      await started.promise

      advanceApiSessionGeneration()
      response.resolve()

      await assertion

      expect(verificationRequests).toBe(0)
      expect(listener).not.toHaveBeenCalled()
    } finally {
      response.resolve()

      window.removeEventListener(
        SESSION_EXPIRED_EVENT,
        listener,
      )
    }
  })

  it('ignores a delayed session verification from the previous session', async () => {
    const started = deferred()
    const response = deferred()
    const listener = vi.fn()

    server.use(
      http.get('*/api/v1/private-probe', () =>
        HttpResponse.json(
          { detail: 'Authentication required' },
          { status: 403 },
        ),
      ),

      http.get('*/api/v1/auth/session', async () => {
        started.resolve()
        await response.promise

        return HttpResponse.json({
          authenticated: false,
        })
      }),
    )

    window.addEventListener(
      SESSION_EXPIRED_EVENT,
      listener,
    )

    try {
      const request = api('/private-probe')

      const assertion = expect(request).rejects.toMatchObject({
        status: 403,
      })

      await started.promise

      advanceApiSessionGeneration()
      response.resolve()

      await assertion

      expect(listener).not.toHaveBeenCalled()
    } finally {
      response.resolve()

      window.removeEventListener(
        SESSION_EXPIRED_EVENT,
        listener,
      )
    }
  })
})
