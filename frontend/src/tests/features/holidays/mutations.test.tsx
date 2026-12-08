import { act } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { RESERVATIONS_CHANGED_EVENT } from '@/api/client'
import { queryKeys } from '@/app/queryKeys'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { useHolidayMutations } from '@/features/holidays/mutations'

const base = '*/api/v1/menus/holidays'

function setupMutations() {
  let mutations!: ReturnType<typeof useHolidayMutations>

  function Probe() {
    mutations = useHolidayMutations()
    return null
  }

  const view = renderWithQueryClient(<Probe />)

  return {
    ...view,
    get mutations() {
      return mutations
    },
  }
}

const payload = {
  date: '2026-12-06',
  description: 'تعطیلی آزمایشی',
}

describe('Holiday mutation infrastructure', () => {
  it('creates a holiday using the existing API payload', async () => {
    const requests: unknown[] = []

    server.use(
      http.post(base, async ({ request }) => {
        requests.push(await request.json())

        return HttpResponse.json(
          { id: 91, ...payload },
          { status: 201 },
        )
      }),
    )

    const view = setupMutations()

    await act(async () => {
      await view.mutations.create.mutateAsync(payload)
    })

    expect(requests).toEqual([payload])
  })

  it('cancels a holiday and returns the restored count', async () => {
    let requests = 0

    server.use(
      http.post(`${base}/71/cancel`, () => {
        requests += 1

        return HttpResponse.json({
          restored_count: 12,
        })
      }),
    )

    const view = setupMutations()

    await act(async () => {
      const result =
        await view.mutations.cancel.mutateAsync(71)

      expect(result.restored_count).toBe(12)
    })

    expect(requests).toBe(1)
  })

  it('invalidates cached holiday lists and previews', async () => {
    server.use(
      http.post(base, () =>
        HttpResponse.json({ id: 91 }, { status: 201 }),
      ),
    )

    const view = setupMutations()
    const client = view.queryClient

    client.setDefaultOptions({
      ...client.getDefaultOptions(),
      queries: {
        ...client.getDefaultOptions().queries,
        gcTime: Infinity,
      },
    })

    const keys = [
      queryKeys.holidays.list('all', 1),
      queryKeys.holidays.list('active', 2),
      queryKeys.holidays.list('cancelled', 1),
      queryKeys.holidays.preview('2026-12-06'),
      queryKeys.holidays.cancelPreview(71),
    ]

    for (const key of keys) {
      client.setQueryData(key, {})
    }

    client.setQueryData(queryKeys.catalog.sides, [])

    await act(async () => {
      await view.mutations.create.mutateAsync(payload)
    })

    for (const key of keys) {
      expect(
        client.getQueryState(key)?.isInvalidated,
      ).toBe(true)
    }

    expect(
      client.getQueryState(
        queryKeys.catalog.sides,
      )?.isInvalidated,
    ).toBe(false)
  })

  it('dispatches exactly one reservation event after success', async () => {
    const listener = vi.fn()

    window.addEventListener(
      RESERVATIONS_CHANGED_EVENT,
      listener,
    )

    server.use(
      http.post(base, () =>
        HttpResponse.json({ id: 91 }, { status: 201 }),
      ),
    )

    try {
      const view = setupMutations()

      await act(async () => {
        await view.mutations.create.mutateAsync(payload)
      })

      expect(listener).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener(
        RESERVATIONS_CHANGED_EVENT,
        listener,
      )
    }
  })

  it('does not retry or dispatch events after failed creation', async () => {
    const listener = vi.fn()
    let requests = 0

    window.addEventListener(
      RESERVATIONS_CHANGED_EVENT,
      listener,
    )

    server.use(
      http.post(base, () => {
        requests += 1

        return HttpResponse.json(
          { detail: 'Temporary server error' },
          { status: 503 },
        )
      }),
    )

    try {
      const view = setupMutations()

      await act(async () => {
        await expect(
          view.mutations.create.mutateAsync(payload),
        ).rejects.toMatchObject({
          status: 503,
        })
      })

      expect(requests).toBe(1)
      expect(listener).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener(
        RESERVATIONS_CHANGED_EVENT,
        listener,
      )
    }
  })

  it('blocks new mutations after session closure', async () => {
    let requests = 0

    server.use(
      http.post(base, () => {
        requests += 1
        return HttpResponse.json({ id: 91 })
      }),
    )

    const view = setupMutations()

    view.mutationScope.close()

    await act(async () => {
      await expect(
        view.mutations.create.mutateAsync(payload),
      ).rejects.toMatchObject({
        name: 'AbortError',
      })
    })

    expect(requests).toBe(0)
  })

  it('does not dispatch success events after a session closes', async () => {
    const listener = vi.fn()

    let release!: () => void
    let markStarted!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    const started = new Promise<void>((resolve) => {
      markStarted = resolve
    })

    window.addEventListener(
      RESERVATIONS_CHANGED_EVENT,
      listener,
    )

    server.use(
      http.post(base, async () => {
        markStarted()

        await pending

        return HttpResponse.json(
          { id: 91 },
          { status: 201 },
        )
      }),
    )

    try {
      const view = setupMutations()

      await act(async () => {
        const operation =
          view.mutations.create.mutateAsync(payload)

        const rejected = expect(
          operation,
        ).rejects.toMatchObject({
          name: 'AbortError',
        })

        await started

        view.mutationScope.close()
        release()

        await rejected
      })

      expect(listener).not.toHaveBeenCalled()
    } finally {
      release()

      window.removeEventListener(
        RESERVATIONS_CHANGED_EVENT,
        listener,
      )
    }
  })
})

describe('Holiday notification synchronization', () => {
  for (const operation of ['create', 'cancel'] as const) {
    it(`invalidates the notification inbox after holiday ${operation}`, async () => {
      server.use(
        http.post(base, () =>
          HttpResponse.json(
            { id: 91 },
            { status: 201 },
          ),
        ),

        http.post(`${base}/71/cancel`, () =>
          HttpResponse.json({
            restored_count: 12,
          }),
        ),
      )

      const view = setupMutations()
      const client = view.queryClient

      client.setDefaultOptions({
        ...client.getDefaultOptions(),
        queries: {
          ...client.getDefaultOptions().queries,
          gcTime: Infinity,
        },
      })

      client.setQueryData(
        queryKeys.notifications.list,
        {
          count: 0,
          next: null,
          previous: null,
          results: [],
        },
      )

      client.setQueryData(
        queryKeys.notifications.unread,
        { unread_count: 0 },
      )

      client.setQueryData(
        queryKeys.notifications.roles,
        [{ name: 'Employee' }],
      )

      await act(async () => {
        if (operation === 'create') {
          await view.mutations.create.mutateAsync(payload)
        } else {
          await view.mutations.cancel.mutateAsync(71)
        }
      })

      expect(
        client.getQueryState(
          queryKeys.notifications.list,
        )?.isInvalidated,
      ).toBe(true)

      expect(
        client.getQueryState(
          queryKeys.notifications.unread,
        )?.isInvalidated,
      ).toBe(true)

      expect(
        client.getQueryState(
          queryKeys.notifications.roles,
        )?.isInvalidated,
      ).toBe(false)
    })
  }
})
