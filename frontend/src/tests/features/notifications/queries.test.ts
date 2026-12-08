import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { createTestQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { notificationQueries } from '@/features/notifications/queries'

const base = '*/api/v1/notifications'

const notification = {
  id: 42,
  title: 'اعلان آزمایشی',
  message: 'متن اعلان',
  notification_type: 'info',
  starts_at: '2026-12-06T08:00:00Z',
  read_at: null,
  is_read: false,
}

const notificationPage = {
  count: 1,
  next: null,
  previous: null,
  results: [notification],
}

describe('Notification query infrastructure', () => {
  it('uses isolated private notification keys', () => {
    expect(
      notificationQueries.list().queryKey,
    ).toEqual([
      'private',
      'notifications',
      'inbox',
      'list',
    ])

    expect(
      notificationQueries.unread().queryKey,
    ).not.toEqual(
      notificationQueries.list().queryKey,
    )

    expect(
      notificationQueries.roles().queryKey,
    ).toEqual([
      'private',
      'notifications',
      'management',
      'roles',
    ])
  })

  it('preserves notification API response contracts', async () => {
    const client = createTestQueryClient()

    server.use(
      http.get(base, () =>
        HttpResponse.json(notificationPage),
      ),

      http.get(`${base}/unread-count`, () =>
        HttpResponse.json({ unread_count: 7 }),
      ),

      http.get(`${base}/manage/roles`, () =>
        HttpResponse.json([
          { name: 'Employee' },
          { name: 'hrFood' },
          { name: 'Viewer' },
        ]),
      ),
    )

    try {
      const [list, unread, roles] = await Promise.all([
        client.fetchQuery(notificationQueries.list()),
        client.fetchQuery(notificationQueries.unread()),
        client.fetchQuery(notificationQueries.roles()),
      ])

      expect(list).toEqual(notificationPage)
      expect(unread).toEqual({ unread_count: 7 })

      expect(roles).toEqual([
        { name: 'Employee' },
        { name: 'hrFood' },
        { name: 'Viewer' },
      ])
    } finally {
      client.clear()
    }
  })

  it('deduplicates concurrent unread count requests', async () => {
    const client = createTestQueryClient()

    let requests = 0

    server.use(
      http.get(`${base}/unread-count`, () => {
        requests += 1

        return HttpResponse.json({
          unread_count: 12,
        })
      }),
    )

    try {
      const results = await Promise.all([
        client.fetchQuery(notificationQueries.unread()),
        client.fetchQuery(notificationQueries.unread()),
        client.fetchQuery(notificationQueries.unread()),
      ])

      expect(results).toEqual([
        { unread_count: 12 },
        { unread_count: 12 },
        { unread_count: 12 },
      ])

      expect(requests).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('reuses a fresh notification list cache', async () => {
    const client = createTestQueryClient()

    let requests = 0

    server.use(
      http.get(base, () => {
        requests += 1
        return HttpResponse.json(notificationPage)
      }),
    )

    try {
      const options = {
        ...notificationQueries.list(),
        gcTime: 300_000,
      }

      for (let cycle = 0; cycle < 5; cycle++) {
        await client.fetchQuery(options)
      }

      expect(requests).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('reuses fresh management roles', async () => {
    const client = createTestQueryClient()

    let requests = 0

    server.use(
      http.get(`${base}/manage/roles`, () => {
        requests += 1

        return HttpResponse.json([
          { name: 'Employee' },
        ])
      }),
    )

    try {
      const options = {
        ...notificationQueries.roles(),
        gcTime: 300_000,
      }

      await client.fetchQuery(options)
      await client.fetchQuery(options)

      expect(requests).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('fetches updated counts after explicit invalidation', async () => {
    const client = createTestQueryClient()

    let requests = 0
    let unread = 7

    server.use(
      http.get(`${base}/unread-count`, () => {
        requests += 1

        return HttpResponse.json({
          unread_count: unread,
        })
      }),
    )

    try {
      const options = {
        ...notificationQueries.unread(),
        gcTime: 300_000,
      }

      expect(
        await client.fetchQuery(options),
      ).toEqual({ unread_count: 7 })

      unread = 2

      await client.invalidateQueries({
        queryKey: queryKeys.notifications.unread,
        exact: true,
        refetchType: 'none',
      })

      expect(
        await client.fetchQuery(options),
      ).toEqual({ unread_count: 2 })

      expect(requests).toBe(2)
    } finally {
      client.clear()
    }
  })

  it('invalidates inbox data without invalidating roles', async () => {
    const client = createTestQueryClient()

    client.setDefaultOptions({
      ...client.getDefaultOptions(),
      queries: {
        ...client.getDefaultOptions().queries,
        gcTime: Infinity,
      },
    })

    try {
      client.setQueryData(
        queryKeys.notifications.list,
        notificationPage,
      )

      client.setQueryData(
        queryKeys.notifications.unread,
        { unread_count: 1 },
      )

      client.setQueryData(
        queryKeys.notifications.roles,
        [{ name: 'Employee' }],
      )

      await client.invalidateQueries({
        queryKey: queryKeys.notifications.inbox,
        refetchType: 'none',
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
    } finally {
      client.clear()
    }
  })

  it('does not retry failed notification requests', async () => {
    const client = createTestQueryClient()

    let requests = 0

    server.use(
      http.get(base, () => {
        requests += 1

        return HttpResponse.json(
          { detail: 'Temporary server error' },
          { status: 503 },
        )
      }),
    )

    try {
      await expect(
        client.fetchQuery(notificationQueries.list()),
      ).rejects.toMatchObject({
        status: 503,
      })

      expect(requests).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('cancels a pending notification request', async () => {
    const client = createTestQueryClient()

    let release!: () => void
    let markStarted!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    const started = new Promise<void>((resolve) => {
      markStarted = resolve
    })

    server.use(
      http.get(base, async () => {
        markStarted()
        await pending

        return HttpResponse.json(notificationPage)
      }),
    )

    try {
      const operation = client.fetchQuery(
        notificationQueries.list(),
      )

      const rejected = expect(operation)
        .rejects.toBeDefined()

      await started

      await client.cancelQueries({
        queryKey: queryKeys.notifications.list,
        exact: true,
      })

      release()

      await rejected

      expect(
        client.getQueryData(
          queryKeys.notifications.list,
        ),
      ).toBeUndefined()
    } finally {
      release()
      client.clear()
    }
  })

  it('uses the intended notification freshness policies', () => {
    expect(
      notificationQueries.list().staleTime,
    ).toBe(30_000)

    expect(
      notificationQueries.unread().staleTime,
    ).toBe(30_000)

    expect(
      notificationQueries.roles().staleTime,
    ).toBe(300_000)

    expect(
      notificationQueries.unread().refetchOnWindowFocus,
    ).toBe(false)

    expect(
      notificationQueries.unread().refetchInterval,
    ).toBeUndefined()
  })
})
