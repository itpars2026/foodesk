import { useRef } from 'react'

import {
  useIsMutating,
  useQueryClient,
  type MutationKey,
} from '@tanstack/react-query'

import type {
  SessionLock,
} from '@/app/sessionLock'

export function useScopedMutationLock(
  registry: SessionLock,
  mutationKey: MutationKey,
) {
  const client = useQueryClient()

  const owner = useRef<object>({})

  const busy = useIsMutating({
    mutationKey,
  }) > 0

  function acquire(): boolean {
    if (
      registry.isLocked(client) ||
      client.isMutating({
        mutationKey,
      }) > 0
    ) {
      return false
    }

    return registry.acquire(
      client,
      owner.current,
    )
  }

  function release(): void {
    registry.release(
      client,
      owner.current,
    )
  }

  return {
    busy,
    acquire,
    release,
  }
}
