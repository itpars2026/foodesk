import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'

import {
  invalidateGroupList,
  invalidateGroupDeletion,
  invalidateGroupMembership,
} from '@/features/groups/invalidation'

function setupClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: Infinity,
        staleTime: Infinity,
        retry: false,
      },
    },
  })

  const keys = [
    queryKeys.groups.list,
    queryKeys.groups.permissions,
    queryKeys.groups.employees,
    queryKeys.groups.members(1),
    queryKeys.groups.members(2),
    queryKeys.notifications.roles,
    queryKeys.notifications.list,
    queryKeys.notifications.unread,
    queryKeys.catalog.foods,
    queryKeys.reservations.wallet,
    queryKeys.profile.details,
  ]

  for (const key of keys) {
    client.setQueryData(key, [])
  }

  return client
}

describe('Group cache invalidation', () => {
  it('invalidates groups and notification roles after group changes', async () => {
    const client = setupClient()

    try {
      await invalidateGroupList(client)

      expect(
        client.getQueryState(
          queryKeys.groups.list,
        )?.isInvalidated,
      ).toBe(true)

      expect(
        client.getQueryState(
          queryKeys.notifications.roles,
        )?.isInvalidated,
      ).toBe(true)
    } finally {
      client.clear()
    }
  })

  it('preserves permissions, employees and members after group changes', async () => {
    const client = setupClient()

    try {
      await invalidateGroupList(client)

      for (const key of [
        queryKeys.groups.permissions,
        queryKeys.groups.employees,
        queryKeys.groups.members(1),
        queryKeys.groups.members(2),
      ]) {
        expect(
          client.getQueryState(key)?.isInvalidated,
        ).toBe(false)
      }
    } finally {
      client.clear()
    }
  })

  it('preserves unrelated private queries', async () => {
    const client = setupClient()

    try {
      await invalidateGroupList(client)

      for (const key of [
        queryKeys.notifications.list,
        queryKeys.notifications.unread,
        queryKeys.catalog.foods,
        queryKeys.reservations.wallet,
        queryKeys.profile.details,
      ]) {
        expect(
          client.getQueryState(key)?.isInvalidated,
        ).toBe(false)
      }
    } finally {
      client.clear()
    }
  })

  it('removes only the deleted group member cache', async () => {
    const client = setupClient()

    try {
      await invalidateGroupDeletion(client, 1)

      expect(
        client.getQueryState(
          queryKeys.groups.members(1),
        ),
      ).toBeUndefined()

      expect(
        client.getQueryState(
          queryKeys.groups.members(2),
        )?.isInvalidated,
      ).toBe(false)

      expect(
        client.getQueryState(
          queryKeys.groups.list,
        )?.isInvalidated,
      ).toBe(true)

      expect(
        client.getQueryState(
          queryKeys.notifications.roles,
        )?.isInvalidated,
      ).toBe(true)

      console.info(
        'GROUP_DELETION_CACHE_VERIFIED=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('invalidates only members of the affected group', async () => {
    const client = setupClient()

    try {
      await invalidateGroupMembership(client, 1)

      expect(
        client.getQueryState(
          queryKeys.groups.members(1),
        )?.isInvalidated,
      ).toBe(true)

      for (const key of [
        queryKeys.groups.members(2),
        queryKeys.groups.list,
        queryKeys.groups.permissions,
        queryKeys.groups.employees,
        queryKeys.notifications.roles,
        queryKeys.notifications.list,
      ]) {
        expect(
          client.getQueryState(key)?.isInvalidated,
        ).toBe(false)
      }

      console.info(
        'GROUP_MEMBERS_TARGETED_INVALIDATION=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })
})
