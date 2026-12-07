import { useRef } from 'react'

import {
  useIsMutating,
  useQueryClient,
} from '@tanstack/react-query'

import type { QueryClient } from '@tanstack/react-query'

import { catalogMutationKeys } from './mutations'

const sessionLocks = new WeakMap<QueryClient, object>()

export function useCatalogMutationLock() {
  const client = useQueryClient()
  const owner = useRef<object>({})

  const busy = useIsMutating({
    mutationKey: catalogMutationKeys.all,
  }) > 0

  function acquire(): boolean {
    if (
      sessionLocks.has(client) ||
      client.isMutating({
        mutationKey: catalogMutationKeys.all,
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
