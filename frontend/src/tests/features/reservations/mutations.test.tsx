import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import {
  RESERVATIONS_CHANGED_EVENT,
} from '@/api/client'

import {
  SessionQueryProvider,
} from '@/app/sessionQueryProvider'

import { server } from '@tests/support/server'

import { useReservationMutations } from '@/features/reservations/mutations'

const payload = {
  reservations: [
    {
      menu: 101,
      building: 7,
      food_quantity: 1,
      sides: [],
      drinks: [],
    },
  ],
}

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <SessionQueryProvider userId={1}>
      {children}
    </SessionQueryProvider>
  )
}

describe('Reservation mutation integration', () => {
  it('creates reservations using one POST request', async () => {
    let requests = 0
    let body: unknown

    server.use(
      http.post('*/api/v1/reservations', async ({ request }) => {
        requests += 1
        body = await request.json()

        return HttpResponse.json([], { status: 201 })
      }),
    )

    const { result } = renderHook(
      () => useReservationMutations(),
      { wrapper: Wrapper },
    )

    await act(async () => {
      await result.current.create.mutateAsync(payload)
    })

    expect(requests).toBe(1)
    expect(body).toEqual(payload)

    await waitFor(() => {
      expect(result.current.create.isSuccess).toBe(true)
    })
  })

  it('updates reservations without changing the payload', async () => {
    let requests = 0
    let body: unknown

    const item = {
      food_quantity: 2,
      sides: [{ side: 11, quantity: 1 }],
      drinks: [{ drink: 21, quantity: 2 }],
    }

    server.use(
      http.patch('*/api/v1/reservations/301', async ({ request }) => {
        requests += 1
        body = await request.json()

        return HttpResponse.json({ id: 301 })
      }),
    )

    const { result } = renderHook(
      () => useReservationMutations(),
      { wrapper: Wrapper },
    )

    await act(async () => {
      await result.current.update.mutateAsync({
        id: 301,
        item,
      })
    })

    expect(requests).toBe(1)
    expect(body).toEqual(item)
    expect(body).not.toHaveProperty('building')
  })

  it('cancels a reservation and publishes one refresh event', async () => {
    let requests = 0
    const listener = vi.fn()

    server.use(
      http.post(
        '*/api/v1/reservations/301/cancel',
        async ({ request }) => {
          requests += 1

          expect(await request.json()).toEqual({})

          return HttpResponse.json({
            id: 301,
            status: 'can',
          })
        },
      ),
    )

    window.addEventListener(
      RESERVATIONS_CHANGED_EVENT,
      listener,
    )

    try {
      const { result } = renderHook(
        () => useReservationMutations(),
        { wrapper: Wrapper },
      )

      await act(async () => {
        await result.current.cancel.mutateAsync(301)
      })

      expect(requests).toBe(1)
      expect(listener).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener(
        RESERVATIONS_CHANGED_EVENT,
        listener,
      )
    }
  })

  it.each([400, 503])(
    'does not retry or publish refresh events after HTTP %i',
    async (status) => {
      let requests = 0
      const listener = vi.fn()

      server.use(
        http.post('*/api/v1/reservations', () => {
          requests += 1

          return HttpResponse.json(
            { detail: 'Reservation failed' },
            { status },
          )
        }),
      )

      window.addEventListener(
        RESERVATIONS_CHANGED_EVENT,
        listener,
      )

      try {
        const { result } = renderHook(
          () => useReservationMutations(),
          { wrapper: Wrapper },
        )

        await act(async () => {
          await expect(
            result.current.create.mutateAsync(payload),
          ).rejects.toMatchObject({ status })
        })

        await waitFor(() => {
          expect(result.current.create.isError).toBe(true)
        })

        expect(requests).toBe(1)
        expect(listener).not.toHaveBeenCalled()
      } finally {
        window.removeEventListener(
          RESERVATIONS_CHANGED_EVENT,
          listener,
        )
      }
    },
  )

  it('does not publish an event after the session is unmounted', async () => {
    const listener = vi.fn()

    let release!: () => void
    let requests = 0

    const response = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.post('*/api/v1/reservations', async () => {
        requests += 1

        await response

        return HttpResponse.json([], { status: 201 })
      }),
    )

    window.addEventListener(
      RESERVATIONS_CHANGED_EVENT,
      listener,
    )

    try {
      const { result, unmount } = renderHook(
        () => useReservationMutations(),
        { wrapper: Wrapper },
      )

      let operation!: Promise<unknown>

      act(() => {
        operation = result.current.create.mutateAsync(payload)
      })

      const assertion = expect(operation).rejects.toMatchObject({
        name: 'AbortError',
      })

      await waitFor(() => {
        expect(requests).toBe(1)
      })

      unmount()

      await assertion

      release()
      await response

      expect(listener).not.toHaveBeenCalled()
      expect(requests).toBe(1)
    } finally {
      release()

      window.removeEventListener(
        RESERVATIONS_CHANGED_EVENT,
        listener,
      )
    }
  })
})
