import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'

import { createQueryClient } from './queryClient'
import { useReservationQueryEvents } from './reservationQueryEvents'
import {
  createSessionMutationScope,
  SessionMutationContext,
} from './sessionMutationScope'

function PrivateQueryScope({
  children,
}: {
  children: ReactNode
}) {
  const [queryClient] = useState(createQueryClient)
  useReservationQueryEvents(queryClient)
  const [mutationScope] = useState(createSessionMutationScope)
  const lifecycleRef = useRef({ generation: 0 })

  useEffect(() => {
    const lifecycle = lifecycleRef.current
    const generation = ++lifecycle.generation

    return () => {
      queueMicrotask(() => {
        if (lifecycle.generation === generation) {
          mutationScope.close()
          queryClient.clear()
        }
      })
    }
  }, [queryClient, mutationScope])

  return (
    <SessionMutationContext.Provider value={mutationScope}>
      <QueryClientProvider client={queryClient}>
        {children}
      </QueryClientProvider>
    </SessionMutationContext.Provider>
  )
}

export function SessionQueryProvider({
  userId,
  children,
}: {
  userId: number
  children: ReactNode
}) {
  return (
    <PrivateQueryScope key={userId}>
      {children}
    </PrivateQueryScope>
  )
}
