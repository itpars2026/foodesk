import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api/client'
import type {
  Profile,
  ProfileOptions,
} from '../../api/types'
import { queryKeys } from '../../app/queryKeys'

export const profileQueries = {
  details: () =>
    queryOptions({
      queryKey: queryKeys.profile.details,
      queryFn: ({ signal }) =>
        api<Profile>('/auth/profile', { signal }),
      staleTime: 0,
    }),

  options: () =>
    queryOptions({
      queryKey: queryKeys.profile.options,
      queryFn: ({ signal }) =>
        api<ProfileOptions>(
          '/auth/profile-options',
          { signal },
        ),
      staleTime: 5 * 60 * 1000,
    }),
}
