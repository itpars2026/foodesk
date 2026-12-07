import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api/client'

import type {
  SubsidyPreferenceMonth,
} from '../../api/types'

import { queryKeys } from '../../app/queryKeys'

export type SubsidyPreferencesResponse = {
  months: SubsidyPreferenceMonth[]
}

export const subsidyQueries = {
  preferences: (enabled: boolean) =>
    queryOptions({
      queryKey: queryKeys.profile.subsidyPreferences,

      queryFn: ({ signal }) =>
        api<SubsidyPreferencesResponse>(
          '/auth/subsidy-preferences',
          { signal },
        ),

      enabled,

      staleTime: 0,
      gcTime: 5 * 60 * 1000,

      retry: false,

      refetchOnMount: 'always',
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),
}
