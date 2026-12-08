import { http, HttpResponse } from 'msw'

import {
  describe,
  expect,
  it,
} from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { createTestQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { reportQueries } from '@/features/reports/queries'

const endpoint = '*/api/v1/reports/daily/buildings'

const from = '2026-11-22'
const to = '2026-12-07'

const report = {
  buildings: [
    {
      building_number: '21001',
      reserved_count: 5,
      days: [
        {
          date: '2026-12-05',
          food: 'چلوکباب',
          reserved_count: 5,
          food_quantity: 7,
        },
      ],
    },
  ],
}

describe('Reports query policies', () => {
  it('uses a private date-range-specific key', () => {
    expect(
      reportQueries.buildings(from, to).queryKey,
    ).toEqual([
      'private',
      'reports',
      'buildings',
      from,
      to,
    ])
  })

  it('isolates queries with different start or end dates', () => {
    const original =
      reportQueries.buildings(from, to).queryKey

    expect(original).not.toEqual(
      reportQueries.buildings(
        '2026-11-23',
        to,
      ).queryKey,
    )

    expect(original).not.toEqual(
      reportQueries.buildings(
        from,
        '2026-12-06',
      ).queryKey,
    )
  })

  it('always treats financial report data as stale', () => {
    const options =
      reportQueries.buildings(from, to)

    expect(options.staleTime).toBe(0)
    expect(options.gcTime).toBe(300000)
    expect(options.refetchOnMount).toBe('always')
  })

  it('does not retry or automatically refetch on focus', () => {
    const options =
      reportQueries.buildings(from, to)

    expect(options.retry).toBe(false)
    expect(options.refetchOnWindowFocus).toBe(false)
    expect(options.refetchOnReconnect).toBe(false)
  })
})

describe('Reports query HTTP contracts', () => {
  it('uses the existing building report endpoint and date parameters', async () => {
    const client = createTestQueryClient()

    const requests: Array<{
      from: string | null
      to: string | null
    }> = []

    server.use(
      http.get(endpoint, ({ request }) => {
        const url = new URL(request.url)

        requests.push({
          from: url.searchParams.get('from'),
          to: url.searchParams.get('to'),
        })

        return HttpResponse.json(report)
      }),
    )

    try {
      const result = await client.fetchQuery(
        reportQueries.buildings(from, to),
      )

      expect(result).toEqual(report)

      expect(requests).toEqual([
        { from, to },
      ])

      expect(
        result.buildings[0].days[0].food_quantity,
      ).toBe(7)
    } finally {
      client.clear()
    }
  })

  it('stores different report ranges independently', async () => {
    const client = createTestQueryClient()

    const firstTo = '2026-11-30'
    const secondTo = '2026-12-07'

    server.use(
      http.get(endpoint, ({ request }) => {
        const end = new URL(
          request.url,
        ).searchParams.get('to')

        return HttpResponse.json({
          buildings: [
            {
              building_number:
                end === firstTo
                  ? '21001'
                  : '21002',

              reserved_count:
                end === firstTo ? 5 : 10,

              days: [],
            },
          ],
        })
      }),
    )

    try {
      const [first, second] = await Promise.all([
        client.fetchQuery(
          reportQueries.buildings(from, firstTo),
        ),

        client.fetchQuery(
          reportQueries.buildings(from, secondTo),
        ),
      ])

      expect(
        first.buildings[0].building_number,
      ).toBe('21001')

      expect(
        second.buildings[0].building_number,
      ).toBe('21002')

      expect(
        client.getQueryData(
          queryKeys.reports.buildings(
            from,
            firstTo,
          ),
        ),
      ).toEqual(first)

      expect(
        client.getQueryData(
          queryKeys.reports.buildings(
            from,
            secondTo,
          ),
        ),
      ).toEqual(second)

      console.info(
        'REPORT_DATE_RANGE_ISOLATION=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('deduplicates concurrent requests for the same range', async () => {
    const client = createTestQueryClient()
    let calls = 0

    server.use(
      http.get(endpoint, () => {
        calls += 1
        return HttpResponse.json(report)
      }),
    )

    try {
      const results = await Promise.all([
        client.fetchQuery(
          reportQueries.buildings(from, to),
        ),

        client.fetchQuery(
          reportQueries.buildings(from, to),
        ),

        client.fetchQuery(
          reportQueries.buildings(from, to),
        ),
      ])

      expect(calls).toBe(1)

      expect(results).toEqual([
        report,
        report,
        report,
      ])

      console.info(
        'REPORT_QUERY_DEDUPLICATION=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('fetches fresh data on repeated explicit requests', async () => {
    const client = createTestQueryClient()
    let calls = 0

    server.use(
      http.get(endpoint, () => {
        calls += 1

        return HttpResponse.json({
          buildings: [
            {
              building_number: '21001',
              reserved_count: calls * 5,
              days: [],
            },
          ],
        })
      }),
    )

    try {
      const first = await client.fetchQuery(
        reportQueries.buildings(from, to),
      )

      const second = await client.fetchQuery(
        reportQueries.buildings(from, to),
      )

      expect(calls).toBe(2)

      expect(
        first.buildings[0].reserved_count,
      ).toBe(5)

      expect(
        second.buildings[0].reserved_count,
      ).toBe(10)

      console.info(
        'REPORT_EXPLICIT_FRESHNESS=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('does not retry failed report requests', async () => {
    const client = createTestQueryClient()
    let calls = 0

    server.use(
      http.get(endpoint, () => {
        calls += 1

        return HttpResponse.json(
          {
            detail: 'Temporary report error',
          },
          { status: 503 },
        )
      }),
    )

    try {
      await expect(
        client.fetchQuery(
          reportQueries.buildings(from, to),
        ),
      ).rejects.toMatchObject({
        status: 503,
      })

      expect(calls).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('does not publish a cancelled report response', async () => {
    const client = createTestQueryClient()

    let release!: () => void
    let markStarted!: () => void

    const pending = new Promise<void>(
      (resolve) => {
        release = resolve
      },
    )

    const started = new Promise<void>(
      (resolve) => {
        markStarted = resolve
      },
    )

    server.use(
      http.get(endpoint, async () => {
        markStarted()

        await pending

        return HttpResponse.json(report)
      }),
    )

    const key =
      queryKeys.reports.buildings(from, to)

    try {
      const result = client
        .fetchQuery(
          reportQueries.buildings(from, to),
        )
        .then(
          () => 'resolved',
          () => 'cancelled',
        )

      await started

      await client.cancelQueries({
        queryKey: key,
        exact: true,
      })

      release()

      expect(await result).toBe('cancelled')

      await new Promise<void>((resolve) => {
        setTimeout(resolve, 100)
      })

      expect(
        client.getQueryData(key),
      ).toBeUndefined()

      expect(
        client.getQueryState(key)?.fetchStatus,
      ).toBe('idle')

      console.info(
        'REPORT_CANCELLED_RESPONSE_REJECTED=SUCCESS',
      )
    } finally {
      release()
      client.clear()
    }
  })
})
