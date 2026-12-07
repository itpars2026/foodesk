import {
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import { api } from '../../api/client'

import type {
  SubsidyPreferenceMonth,
} from '../../api/types'

import { queryKeys } from '../../app/queryKeys'

import {
  useSessionMutationScope,
} from '../../app/sessionMutationScope'

import type {
  SubsidyPreferencesResponse,
} from './queries'

export type SubsidyPreferenceChanges = {
  jalali_year: number
  jalali_month: number
  receive_subsidy: boolean
}

export function useUpdateSubsidyMutation() {
  const client = useQueryClient()
  const scope = useSessionMutationScope()

  return useMutation({
    mutationKey: [
      ...queryKeys.profile.subsidyPreferences,
      'update',
    ],

    retry: false,
    networkMode: 'always',

    mutationFn: (changes: SubsidyPreferenceChanges) =>
      scope.run(signal =>
        api<SubsidyPreferenceMonth>(
          '/auth/subsidy-preferences',
          {
            method: 'PATCH',
            body: JSON.stringify(changes),
            signal,
          },
        ),
      ),

    onSuccess: async (updated) => {
      if (!scope.isActive()) return

      await client.cancelQueries({
        queryKey:
          queryKeys.profile.subsidyPreferences,
        exact: true,
      })

      if (!scope.isActive()) return

      client.setQueryData<SubsidyPreferencesResponse>(
        queryKeys.profile.subsidyPreferences,
        current => {
          if (!current) return current

          return {
            ...current,

            months: current.months.map(month =>
              month.jalali_year === updated.jalali_year &&
              month.jalali_month === updated.jalali_month
                ? updated
                : month,
            ),
          }
        },
      )

      await client.cancelQueries({
        queryKey:
          queryKeys.reservations.historySubsidies,
        exact: true,
      })

      if (!scope.isActive()) return

      await client.invalidateQueries({
        queryKey:
          queryKeys.reservations.historySubsidies,
        exact: true,
        refetchType: 'active',
      })
    },
  })
}
