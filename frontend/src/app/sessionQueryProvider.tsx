import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'

import { createQueryClient } from './queryClient'

function PrivateQueryScope({
  children,
}: {
  children: ReactNode
}) {
  const [queryClient] = useState(createQueryClient)
  const lifecycleRef = useRef({ generation: 0 })

  useEffect(() => {
    const lifecycle = lifecycleRef.current
    const generation = ++lifecycle.generation

    return () => {
      queueMicrotask(() => {
        if (lifecycle.generation === generation) {
          queryClient.clear()
        }
      })
    }
  }, [queryClient])

  return (
    <QueryClientProvider client={queryClient}>
      {children}
    </QueryClientProvider>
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
