import {
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import { api } from '../../api/client'
import type { Profile } from '../../api/types'
import { queryKeys } from '../../app/queryKeys'
import {
  useSessionMutationScope,
} from '../../app/sessionMutationScope'

type ProfileChanges = {
  building?: number
  department?: number
}

export function useUpdateProfileMutation() {
  const client = useQueryClient()
  const scope = useSessionMutationScope()

  return useMutation({
    mutationKey: [
      ...queryKeys.profile.details,
      'update',
    ],

    retry: false,
    networkMode: 'always',

    mutationFn: (changes: ProfileChanges) =>
      scope.run(signal =>
        api<Profile>('/auth/profile', {
          method: 'PATCH',
          body: JSON.stringify(changes),
          signal,
        }),
      ),

    onSuccess: async (updated) => {
      if (!scope.isActive()) return

      await client.cancelQueries({
        queryKey: queryKeys.profile.details,
        exact: true,
      })

      if (!scope.isActive()) return

      client.setQueryData(
        queryKeys.profile.details,
        updated,
      )
    },
  })
}
