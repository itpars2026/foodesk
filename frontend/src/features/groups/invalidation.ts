import type { QueryClient } from '@tanstack/react-query'

import { queryKeys } from '../../app/queryKeys'
import { invalidateFresh } from '../../app/queryInvalidation'

export async function invalidateGroupList(
  client: QueryClient,
): Promise<void> {
  await Promise.all([
    invalidateFresh(
      client,
      queryKeys.groups.list,
      true,
    ),

    invalidateFresh(
      client,
      queryKeys.notifications.roles,
      true,
    ),
  ])
}

export async function invalidateGroupDeletion(
  client: QueryClient,
  groupId: number,
): Promise<void> {
  const membersKey =
    queryKeys.groups.members(groupId)

  await client.cancelQueries({
    queryKey: membersKey,
    exact: true,
  })

  client.removeQueries({
    queryKey: membersKey,
    exact: true,
  })

  await invalidateGroupList(client)
}

export async function invalidateGroupMembership(
  client: QueryClient,
  groupId: number,
): Promise<void> {
  await invalidateFresh(
    client,
    queryKeys.groups.members(groupId),
    true,
  )
}
