import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api/client'
import { queryKeys } from '../../app/queryKeys'

import type {
  BuildingReportResponse,
} from './types'

export const reportQueries = {
  buildings: (from: string, to: string) =>
    queryOptions({
      queryKey: queryKeys.reports.buildings(
        from,
        to,
      ),

      queryFn: ({ signal }) => {
        const query = new URLSearchParams({
          from,
          to,
        })

        return api<BuildingReportResponse>(
          `/reports/daily/buildings?${query.toString()}`,
          { signal },
        )
      },

      staleTime: 0,
      gcTime: 5 * 60 * 1000,

      retry: false,

      refetchOnMount: 'always',
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),
}
