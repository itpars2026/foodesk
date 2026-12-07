import { useRef } from 'react'

import {
  useIsMutating,
  useQueryClient,
} from '@tanstack/react-query'

import type { QueryClient } from '@tanstack/react-query'

import { groupMutationKeys } from './mutations'

const sessionLocks = new WeakMap<QueryClient, object>()

export function useGroupMutationLock() {
  const client = useQueryClient()
  const owner = useRef<object>({})

  const busy = useIsMutating({
    mutationKey: groupMutationKeys.all,
  }) > 0

  function acquire(): boolean {
    if (
      sessionLocks.has(client) ||
      client.isMutating({
        mutationKey: groupMutationKeys.all,
      }) > 0
    ) {
      return false
    }

    sessionLocks.set(client, owner.current)

    return true
  }

  function release(): void {
    if (sessionLocks.get(client) === owner.current) {
      sessionLocks.delete(client)
    }
  }

  return {
    busy,
    acquire,
    release,
  }
}
