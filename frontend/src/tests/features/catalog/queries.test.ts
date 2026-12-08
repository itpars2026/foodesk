import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { createTestQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { catalogQueries } from '@/features/catalog/queries'

import {
  reservationCatalogQueries,
} from '@/features/reservations/queries'

const cases = [
  {
    kind: 'foods',
    endpoint: '/foods',
    staleTime: 120000,
  },
  {
    kind: 'sides',
    endpoint: '/sides',
    staleTime: 120000,
  },
  {
    kind: 'drinks',
    endpoint: '/drinks',
    staleTime: 120000,
  },
  {
    kind: 'categories',
    endpoint: '/menu-categories',
    staleTime: 300000,
  },
] as const

describe('Shared catalog query policies', () => {
  for (const { kind, endpoint, staleTime } of cases) {
    it(`uses the private key and expected freshness for ${kind}`, () => {
      const options = catalogQueries[kind]()

      expect(options.queryKey).toEqual(
        queryKeys.catalog[kind],
      )

      expect(options.staleTime).toBe(staleTime)
      expect(options.gcTime).toBe(300000)

      expect(options.retry).toBe(false)

      expect(options.refetchOnMount).toBe('always')
      expect(options.refetchOnWindowFocus).toBe(false)
      expect(options.refetchOnReconnect).toBe(false)
    })

    it(`fetches ${kind} from the correct endpoint`, async () => {
      const client = createTestQueryClient()
      let requests = 0

      server.use(
        http.get(`*/api/v1${endpoint}`, () => {
          requests += 1
          return HttpResponse.json([])
        }),
      )

      try {
        const result = await (
          kind === 'foods'
            ? client.fetchQuery(catalogQueries.foods())
            : kind === 'sides'
              ? client.fetchQuery(catalogQueries.sides())
              : kind === 'drinks'
                ? client.fetchQuery(catalogQueries.drinks())
                : client.fetchQuery(catalogQueries.categories())
        )

        expect(result).toEqual([])

        expect(requests).toBe(1)

        expect(
          client.getQueryData(queryKeys.catalog[kind]),
        ).toEqual([])
      } finally {
        client.clear()
      }
    })
  }

  it('uses distinct cache entries for all catalog resources', () => {
    const keys = cases.map(
      ({ kind }) =>
        JSON.stringify(catalogQueries[kind]().queryKey),
    )

    expect(new Set(keys).size).toBe(4)
  })

  it('preserves the reservation catalog compatibility export', () => {
    expect(reservationCatalogQueries).toBe(
      catalogQueries,
    )
  })

  it('deduplicates concurrent consumers of the same catalog query', async () => {
    const client = createTestQueryClient()
    let requests = 0

    server.use(
      http.get('*/api/v1/sides', () => {
        requests += 1
        return HttpResponse.json([])
      }),
    )

    try {
      await Promise.all([
        client.fetchQuery(catalogQueries.sides()),
        client.fetchQuery(
          reservationCatalogQueries.sides(),
        ),
        client.fetchQuery(catalogQueries.sides()),
      ])

      expect(requests).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('does not retry a failed catalog request', async () => {
    const client = createTestQueryClient()
    let requests = 0

    server.use(
      http.get('*/api/v1/foods', () => {
        requests += 1

        return HttpResponse.json(
          { detail: 'Temporary server error' },
          { status: 503 },
        )
      }),
    )

    try {
      await expect(
        client.fetchQuery(catalogQueries.foods()),
      ).rejects.toMatchObject({
        status: 503,
      })

      expect(requests).toBe(1)
    } finally {
      client.clear()
    }
  })
})
