import { useCallback } from 'react'

import {
  useQueries,
  useQueryClient,
} from '@tanstack/react-query'

import { queryKeys } from '@/app/queryKeys'
import { getApiMessage } from '@/utils/errors'

import type {
  ManagedGroup,
  AssignablePermission,
} from '@/features/groups/api'

import { groupQueries } from '@/features/groups/queries'

const EMPTY_GROUPS: ManagedGroup[] = []
const EMPTY_PERMISSIONS: AssignablePermission[] = []

export function useGroups() {
  const client = useQueryClient()

  const [groups, permissions] = useQueries({
    queries: [
      groupQueries.list(),
      groupQueries.permissions(),
    ],
  })

  const refreshAll = useCallback(async () => {
    await Promise.all([
      client.refetchQueries(
        {
          queryKey: queryKeys.groups.list,
          exact: true,
          type: 'active',
        },
        {
          cancelRefetch: false,
        },
      ),

      client.refetchQueries(
        {
          queryKey: queryKeys.groups.permissions,
          exact: true,
          type: 'active',
        },
        {
          cancelRefetch: false,
        },
      ),
    ])
  }, [client])

  const failedQuery = [groups, permissions].find(
    (query) => query.isError,
  )

  return {
    groups: groups.data ?? EMPTY_GROUPS,

    permissions:
      permissions.data ?? EMPTY_PERMISSIONS,

    loading:
      groups.isPending ||
      permissions.isPending,

    refreshing:
      groups.isFetching ||
      permissions.isFetching,

    ready:
      groups.isSuccess &&
      permissions.isSuccess,

    error: failedQuery
      ? getApiMessage(failedQuery.error)
      : '',

    refreshAll,
  }
}
