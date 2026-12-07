import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api/client'
import type { Reservation } from '../../api/types'
import { queryKeys } from '../../app/queryKeys'

import type {
  HistorySubsidiesResponse,
} from './types'

const historyQueryPolicy = {
  staleTime: 0,
  gcTime: 5 * 60 * 1000,
  retry: false,
  refetchOnMount: 'always',
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const

export const historyQueries = {
  reservations: () =>
    queryOptions({
      ...historyQueryPolicy,

      queryKey: queryKeys.reservations.history,

      queryFn: ({ signal }) =>
        api<Reservation[]>('/reservations', {
          signal,
        }),
    }),

  subsidies: (enabled: boolean) =>
    queryOptions({
      ...historyQueryPolicy,

      queryKey: queryKeys.reservations.historySubsidies,

      enabled,

      queryFn: ({ signal }) =>
        api<HistorySubsidiesResponse>(
          '/reservations/history-subsidies',
          { signal },
        ),
    }),
}
