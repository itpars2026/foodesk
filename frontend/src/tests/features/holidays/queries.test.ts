import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { createTestQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'
import { holidayQueries } from '@/features/holidays/queries'

const base = '*/api/v1/menus/holidays'

const emptyPage = {
  count: 0,
  next: null,
  previous: null,
  results: [],
}

describe('Holiday query infrastructure', () => {
  it('uses isolated private management query keys', () => {
    expect(
      holidayQueries.list('active', 2).queryKey,
    ).toEqual([
      'private',
      'holidays',
      'list',
      'active',
      2,
    ])

    expect(
      holidayQueries.list('all', 1).queryKey,
    ).not.toEqual(
      holidayQueries.list('active', 1).queryKey,
    )

    expect(
      holidayQueries.list('all', 1).queryKey,
    ).not.toEqual(
      queryKeys.reservations.holidays('2026-12-05'),
    )
  })

  it('preserves the status and page API parameters', async () => {
    const client = createTestQueryClient()

    const requests: string[] = []

    server.use(
      http.get(base, ({ request }) => {
        const params = new URL(request.url).searchParams

        requests.push(
          `${params.get('status')}:${params.get('page')}`,
        )

        return HttpResponse.json(emptyPage)
      }),
    )

    try {
      await client.fetchQuery(
        holidayQueries.list('all', 1),
      )

      await client.fetchQuery(
        holidayQueries.list('active', 2),
      )

      await client.fetchQuery(
        holidayQueries.list('cancelled', 1),
      )

      expect(requests).toEqual([
        'all:1',
        'active:2',
        'cancelled:1',
      ])
    } finally {
      client.clear()
    }
  })

  it('deduplicates concurrent list requests', async () => {
    const client = createTestQueryClient()
    let requests = 0

    server.use(
      http.get(base, () => {
        requests += 1
        return HttpResponse.json(emptyPage)
      }),
    )

    try {
      const results = await Promise.all([
        client.fetchQuery(
          holidayQueries.list('all', 1),
        ),
        client.fetchQuery(
          holidayQueries.list('all', 1),
        ),
      ])

      expect(results).toEqual([
        emptyPage,
        emptyPage,
      ])

      expect(requests).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('fetches a fresh creation preview each time', async () => {
    const client = createTestQueryClient()
    let requests = 0

    server.use(
      http.get(`${base}/preview`, ({ request }) => {
        requests += 1

        return HttpResponse.json({
          date: new URL(request.url).searchParams.get('date'),
          is_holiday: false,
          reservation_count: requests,
          affected_users: requests,
          total_toman: requests * 100000,
        })
      }),
    )

    try {
      const first = await client.fetchQuery(
        holidayQueries.preview('2026-12-06'),
      )

      const second = await client.fetchQuery(
        holidayQueries.preview('2026-12-06'),
      )

      expect(first.reservation_count).toBe(1)
      expect(second.reservation_count).toBe(2)
      expect(second.total_toman).toBe(200000)
      expect(requests).toBe(2)
    } finally {
      client.clear()
    }
  })

  it('fetches a fresh cancellation preview each time', async () => {
    const client = createTestQueryClient()
    let requests = 0

    server.use(
      http.get(`${base}/71/cancel-preview`, () => {
        requests += 1

        return HttpResponse.json({
          id: 71,
          date: '2026-12-02',
          reservation_count: requests,
          affected_users: requests,
          total_toman: requests * 150000,
        })
      }),
    )

    try {
      const first = await client.fetchQuery(
        holidayQueries.cancelPreview(71),
      )

      const second = await client.fetchQuery(
        holidayQueries.cancelPreview(71),
      )

      expect(first.reservation_count).toBe(1)
      expect(second.reservation_count).toBe(2)
      expect(second.total_toman).toBe(300000)
      expect(requests).toBe(2)
    } finally {
      client.clear()
    }
  })

  it('does not retry a failed holiday request', async () => {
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
        client.fetchQuery(
          holidayQueries.list('all', 1),
        ),
      ).rejects.toMatchObject({
        status: 503,
      })

      expect(requests).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('cancels a pending preview without populating the cache', async () => {
    const client = createTestQueryClient()

    let release!: () => void
    let markStarted!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    const started = new Promise<void>((resolve) => {
      markStarted = resolve
    })

    const options = holidayQueries.preview('2026-12-06')

    server.use(
      http.get(`${base}/preview`, async () => {
        markStarted()

        await pending

        return HttpResponse.json({
          date: '2026-12-06',
          is_holiday: false,
          reservation_count: 100,
          affected_users: 100,
          total_toman: 10000000,
        })
      }),
    )

    try {
      const request = client.fetchQuery(options)

      const rejected = expect(request).rejects.toBeDefined()

      await started

      await client.cancelQueries({
        queryKey: options.queryKey,
        exact: true,
      })

      release()

      await rejected

      expect(
        client.getQueryData(options.queryKey),
      ).toBeUndefined()
    } finally {
      release()
      client.clear()
    }
  })
})
