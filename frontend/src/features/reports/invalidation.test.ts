import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '../../app/queryKeys'

import {
  invalidateReservationQueries,
} from '../../app/reservationQueryEvents'

function setupClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: Infinity,
        staleTime: Infinity,
        retry: false,
      },
    },
  })
}

describe('Report reservation event invalidation', () => {
  it('invalidates every cached report date range', async () => {
    const client = setupClient()

    const keys = [
      queryKeys.reports.buildings(
        '2026-11-22',
        '2026-12-07',
      ),

      queryKeys.reports.buildings(
        '2026-11-01',
        '2026-11-21',
      ),

      queryKeys.reports.buildings(
        '2026-12-01',
        '2026-12-07',
      ),
    ]

    try {
      for (const key of keys) {
        client.setQueryData(key, {
          buildings: [],
        })
      }

      await invalidateReservationQueries(client)

      for (const key of keys) {
        expect(
          client.getQueryState(key)?.isInvalidated,
        ).toBe(true)

        expect(
          client.getQueryData(key),
        ).toEqual({
          buildings: [],
        })
      }

      console.info(
        'REPORT_ALL_RANGES_INVALIDATED=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('preserves unrelated private query caches', async () => {
    const client = setupClient()

    const keys = [
      queryKeys.groups.list,
      queryKeys.groups.permissions,
      queryKeys.groups.employees,
      queryKeys.groups.members(2),
      queryKeys.catalog.foods,
      queryKeys.catalog.sides,
      queryKeys.notifications.roles,
      queryKeys.notifications.list,
      queryKeys.profile.details,
    ]

    try {
      for (const key of keys) {
        client.setQueryData(key, [])
      }

      await invalidateReservationQueries(client)

      for (const key of keys) {
        expect(
          client.getQueryState(key)?.isInvalidated,
        ).toBe(false)
      }

      console.info(
        'REPORT_INVALIDATION_UNRELATED_CACHE_PRESERVED=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('does not fetch inactive cached reports', async () => {
    const client = setupClient()

    const key = queryKeys.reports.buildings(
      '2026-11-22',
      '2026-12-07',
    )

    let calls = 0

    try {
      await client.fetchQuery({
        queryKey: key,
        queryFn: async () => {
          calls += 1

          return {
            buildings: [],
          }
        },
      })

      await invalidateReservationQueries(client)

      expect(calls).toBe(1)

      expect(
        client.getQueryState(key)?.isInvalidated,
      ).toBe(true)

      console.info(
        'REPORT_INACTIVE_CACHE_NO_EXTRA_HTTP=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })
})
