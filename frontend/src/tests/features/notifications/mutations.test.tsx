import { act } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { useNotificationMutations } from '@/features/notifications/mutations'
import type { CreateNotificationPayload } from '@/features/notifications/mutations'

const base = '*/api/v1/notifications'

const notification = {
  id: 42,
  title: 'اعلان آزمایشی',
  message: 'متن اعلان',
  notification_type: 'info',
  starts_at: '2026-12-06T08:00:00Z',
  read_at: '2026-12-06T09:00:00Z',
  is_read: true,
}

const payload: CreateNotificationPayload = {
  title: 'اطلاعیه سازمانی',
  message: 'متن اطلاعیه',
  notification_type: 'warning',
  send_to_all: false,
  role_names: ['Employee', 'Viewer'],
}

function setupMutations() {
  let mutations!: ReturnType<
    typeof useNotificationMutations
  >

  function Probe() {
    mutations = useNotificationMutations()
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

function seedCache(
  view: ReturnType<typeof setupMutations>,
) {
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
      count: 1,
      next: null,
      previous: null,
      results: [notification],
    },
  )

  client.setQueryData(
    queryKeys.notifications.unread,
    { unread_count: 7 },
  )

  client.setQueryData(
    queryKeys.notifications.roles,
    [{ name: 'Employee' }],
  )

  client.setQueryData(
    queryKeys.catalog.sides,
    [],
  )
}

describe('Notification mutation infrastructure', () => {
  it('marks an individual notification as read', async () => {
    let requests = 0

    server.use(
      http.post(`${base}/42/read`, () => {
        requests += 1
        return HttpResponse.json(notification)
      }),
    )

    const view = setupMutations()

    await act(async () => {
      const result =
        await view.mutations.read.mutateAsync(42)

      expect(result.id).toBe(42)
      expect(result.is_read).toBe(true)
    })

    expect(requests).toBe(1)
  })

  it('returns the server read-all response', async () => {
    let requests = 0

    server.use(
      http.post(`${base}/read-all`, () => {
        requests += 1

        return HttpResponse.json({
          marked_read: 12,
          unread_count: 0,
        })
      }),
    )

    const view = setupMutations()

    await act(async () => {
      const result =
        await view.mutations.readAll.mutateAsync()

      expect(result).toEqual({
        marked_read: 12,
        unread_count: 0,
      })
    })

    expect(requests).toBe(1)
  })

  it('preserves the role-targeted publication payload', async () => {
    const requests: unknown[] = []

    server.use(
      http.post(`${base}/manage`, async ({ request }) => {
        requests.push(await request.json())

        return HttpResponse.json({
          id: 81,
          title: payload.title,
          recipient_count: 160,
          send_to_all: false,
          role_names: payload.role_names,
        }, { status: 201 })
      }),
    )

    const view = setupMutations()

    await act(async () => {
      const result =
        await view.mutations.create.mutateAsync(
          payload,
        )

      expect(result.recipient_count).toBe(160)
    })

    expect(requests).toEqual([payload])
  })

  it('preserves the broadcast publication payload', async () => {
    const requests: unknown[] = []

    const broadcast: CreateNotificationPayload = {
      title: 'اعلان عمومی',
      message: 'متن عمومی',
      notification_type: 'info',
      send_to_all: true,
    }

    server.use(
      http.post(`${base}/manage`, async ({ request }) => {
        requests.push(await request.json())

        return HttpResponse.json({
          id: 82,
          title: broadcast.title,
          recipient_count: 486,
          send_to_all: true,
          role_names: [],
        }, { status: 201 })
      }),
    )

    const view = setupMutations()

    await act(async () => {
      await view.mutations.create.mutateAsync(
        broadcast,
      )
    })

    expect(requests).toEqual([broadcast])
  })

  it('invalidates inbox after reading a notification', async () => {
    server.use(
      http.post(`${base}/42/read`, () =>
        HttpResponse.json(notification),
      ),
    )

    const view = setupMutations()

    seedCache(view)

    await act(async () => {
      await view.mutations.read.mutateAsync(42)
    })

    for (const key of [
      queryKeys.notifications.list,
      queryKeys.notifications.unread,
    ]) {
      expect(
        view.queryClient.getQueryState(key)?.isInvalidated,
      ).toBe(true)
    }

    for (const key of [
      queryKeys.notifications.roles,
      queryKeys.catalog.sides,
    ]) {
      expect(
        view.queryClient.getQueryState(key)?.isInvalidated,
      ).toBe(false)
    }
  })

  it('invalidates inbox after reading all notifications', async () => {
    server.use(
      http.post(`${base}/read-all`, () =>
        HttpResponse.json({
          marked_read: 7,
          unread_count: 0,
        }),
      ),
    )

    const view = setupMutations()

    seedCache(view)

    await act(async () => {
      await view.mutations.readAll.mutateAsync()
    })

    expect(
      view.queryClient.getQueryState(
        queryKeys.notifications.list,
      )?.isInvalidated,
    ).toBe(true)

    expect(
      view.queryClient.getQueryState(
        queryKeys.notifications.unread,
      )?.isInvalidated,
    ).toBe(true)
  })

  it('invalidates inbox after successful publication', async () => {
    server.use(
      http.post(`${base}/manage`, () =>
        HttpResponse.json({
          id: 81,
          title: payload.title,
          recipient_count: 160,
          send_to_all: false,
          role_names: payload.role_names,
        }, { status: 201 }),
      ),
    )

    const view = setupMutations()

    seedCache(view)

    await act(async () => {
      await view.mutations.create.mutateAsync(
        payload,
      )
    })

    expect(
      view.queryClient.getQueryState(
        queryKeys.notifications.list,
      )?.isInvalidated,
    ).toBe(true)

    expect(
      view.queryClient.getQueryState(
        queryKeys.notifications.unread,
      )?.isInvalidated,
    ).toBe(true)

    expect(
      view.queryClient.getQueryState(
        queryKeys.notifications.roles,
      )?.isInvalidated,
    ).toBe(false)
  })

  it('does not retry or invalidate after failed publication', async () => {
    let requests = 0

    server.use(
      http.post(`${base}/manage`, () => {
        requests += 1

        return HttpResponse.json(
          { detail: 'Temporary server error' },
          { status: 503 },
        )
      }),
    )

    const view = setupMutations()

    seedCache(view)

    const invalidate = vi.spyOn(
      view.queryClient,
      'invalidateQueries',
    )

    await act(async () => {
      await expect(
        view.mutations.create.mutateAsync(
          payload,
        ),
      ).rejects.toMatchObject({
        status: 503,
      })
    })

    expect(requests).toBe(1)
    expect(invalidate).not.toHaveBeenCalled()

    expect(
      view.queryClient.getQueryState(
        queryKeys.notifications.unread,
      )?.isInvalidated,
    ).toBe(false)
  })

  it('blocks new notification mutations after session closure', async () => {
    let requests = 0

    server.use(
      http.post(`${base}/42/read`, () => {
        requests += 1
        return HttpResponse.json(notification)
      }),
    )

    const view = setupMutations()

    view.mutationScope.close()

    await act(async () => {
      await expect(
        view.mutations.read.mutateAsync(42),
      ).rejects.toMatchObject({
        name: 'AbortError',
      })
    })

    expect(requests).toBe(0)
  })

  it('does not invalidate cache after a pending session closes', async () => {
    let release!: () => void
    let markStarted!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    const started = new Promise<void>((resolve) => {
      markStarted = resolve
    })

    server.use(
      http.post(`${base}/42/read`, async () => {
        markStarted()

        await pending

        return HttpResponse.json(notification)
      }),
    )

    const view = setupMutations()

    const invalidate = vi.spyOn(
      view.queryClient,
      'invalidateQueries',
    )

    try {
      await act(async () => {
        const operation =
          view.mutations.read.mutateAsync(42)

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

      expect(invalidate).not.toHaveBeenCalled()
    } finally {
      release()
    }
  })
})
