import { useReservationQueryEvents } from '@/app/reservationQueryEvents'
import { useEffect, useRef } from 'react'
import type {
  ComponentType,
  ReactElement,
  ReactNode,
} from 'react'
import { render } from '@testing-library/react'
import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'

import {
  createSessionMutationScope,
  SessionMutationContext,
} from '@/app/sessionMutationScope'

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
        staleTime: 0,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: {
        retry: false,
      },
    },
  })
}

function TestSessionScope({
  scope,
  queryClient,
  children,
}: {
  scope: ReturnType<typeof createSessionMutationScope>
  queryClient: QueryClient
  children: ReactNode
}) {
  useReservationQueryEvents(queryClient)

  const lifecycleRef = useRef({ generation: 0 })

  useEffect(() => {
    const lifecycle = lifecycleRef.current
    const generation = ++lifecycle.generation

    return () => {
      queueMicrotask(() => {
        if (lifecycle.generation === generation) {
          scope.close()
        }
      })
    }
  }, [scope])

  return (
    <SessionMutationContext.Provider value={scope}>
      {children}
    </SessionMutationContext.Provider>
  )
}

export function renderWithQueryClient(
  element: ReactElement,
  AdditionalWrapper?: ComponentType<{
    children: ReactNode
  }>,
) {
  const queryClient = createTestQueryClient()

  const mutationScope = createSessionMutationScope()

  function Wrapper({
    children,
  }: {
    children: ReactNode
  }) {
    return (
      <TestSessionScope
        scope={mutationScope}
        queryClient={queryClient}
      >
        <QueryClientProvider client={queryClient}>
          {AdditionalWrapper ? (
            <AdditionalWrapper>
              {children}
            </AdditionalWrapper>
          ) : children}
        </QueryClientProvider>
      </TestSessionScope>
    )
  }

  const result = render(element, {
    wrapper: Wrapper,
  })

  return {
    ...result,
    queryClient,
    mutationScope,
  }
}
