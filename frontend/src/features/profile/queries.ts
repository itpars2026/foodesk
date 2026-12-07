import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api/client'

import type {
  Profile,
  ProfileOptions,
} from '../../api/types'

import { queryKeys } from '../../app/queryKeys'

const profileQueryPolicy = {
  gcTime: 5 * 60 * 1000,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const

export const profileQueries = {
  details: () =>
    queryOptions({
      ...profileQueryPolicy,

      queryKey: queryKeys.profile.details,

      queryFn: ({ signal }) =>
        api<Profile>(
          '/auth/profile',
          { signal },
        ),

      staleTime: 0,
      refetchOnMount: 'always',
    }),

  options: () =>
    queryOptions({
      ...profileQueryPolicy,

      queryKey: queryKeys.profile.options,

      queryFn: ({ signal }) =>
        api<ProfileOptions>(
          '/auth/profile-options',
          { signal },
        ),

      staleTime: 5 * 60 * 1000,
      refetchOnMount: true,
    }),
}
