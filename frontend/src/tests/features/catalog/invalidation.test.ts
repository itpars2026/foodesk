import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { createTestQueryClient } from '@tests/support/queryClient'

import {
  invalidateCatalogCreation,
  invalidateCatalogUpdate,
  invalidateMenuCreation,
  invalidateMenuCategories,
} from '@/features/catalog/invalidation'

const kinds = [
  'foods',
  'sides',
  'drinks',
] as const

const keys = {
  foods: queryKeys.catalog.foods,
  sides: queryKeys.catalog.sides,
  drinks: queryKeys.catalog.drinks,
  categories: queryKeys.catalog.categories,
  managedCategories: [
    ...queryKeys.catalog.categories,
    'management',
  ] as const,

  weeklyOne:
    queryKeys.reservations.weekly('2026-12-05'),

  weeklyTwo:
    queryKeys.reservations.weekly('2026-12-12'),

  history: queryKeys.reservations.history,

  wallet: queryKeys.reservations.wallet,

  holidays:
    queryKeys.reservations.holidays('2026-12-05'),

  profile: queryKeys.profile.details,

  notifications: queryKeys.notifications.unread,
}

function setupCache() {
  const client = createTestQueryClient()

  client.setDefaultOptions({
    queries: {
      gcTime: Infinity,
      retry: false,
    },
  })

  for (const key of Object.values(keys)) {
    client.setQueryData(key, [])
  }

  return client
}

type CacheName = keyof typeof keys

function expectInvalidation(
  client: ReturnType<typeof setupCache>,
  invalidated: CacheName[],
) {
  for (const name of Object.keys(keys) as CacheName[]) {
    expect(
      client.getQueryState(keys[name])?.isInvalidated,
      `Unexpected invalidation for ${name}`,
    ).toBe(invalidated.includes(name))
  }
}

describe('Catalog cache invalidation', () => {
  for (const kind of kinds) {
    it(`invalidates only ${kind} after creation`, async () => {
      const client = setupCache()

      try {
        await invalidateCatalogCreation(
          client,
          kind,
        )

        expectInvalidation(client, [kind])
      } finally {
        client.clear()
      }
    })

    it(`invalidates ${kind} and reservation data after editing`, async () => {
      const client = setupCache()

      try {
        await invalidateCatalogUpdate(
          client,
          kind,
        )

        expectInvalidation(client, [
          kind,
          'weeklyOne',
          'weeklyTwo',
          'history',
        ])
      } finally {
        client.clear()
      }
    })
  }

  it('invalidates weekly menus after menu creation', async () => {
    const client = setupCache()

    try {
      await invalidateMenuCreation(client)

      expectInvalidation(client, [
        'weeklyOne',
        'weeklyTwo',
      ])
    } finally {
      client.clear()
    }
  })
})


describe('Menu category cache invalidation', () => {
  it('invalidates category and reservation caches only', async () => {
    const client = setupCache()

    try {
      await invalidateMenuCategories(client)

      expectInvalidation(client, [
        'categories',
        'managedCategories',
        'weeklyOne',
        'weeklyTwo',
        'history',
      ])
    } finally {
      client.clear()
    }
  })
})
