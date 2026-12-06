import { useMutation, useQueryClient } from '@tanstack/react-query'

import {
  api,
  RESERVATIONS_CHANGED_EVENT,
} from '../../api/client'

import { queryKeys } from '../../app/queryKeys'
import { invalidateNotificationInbox } from '../notifications/invalidation'
import { invalidateFresh } from '../../app/queryInvalidation'
import { useSessionMutationScope } from '../../app/sessionMutationScope'

export type CreateHolidayPayload = {
  date: string
  description: string
}

export type CancelHolidayResponse = {
  restored_count: number
}

export function useHolidayMutations() {
  const queryClient = useQueryClient()
  const scope = useSessionMutationScope()

  async function synchronizeAfterMutation() {
    if (!scope.isActive()) return

    window.dispatchEvent(
      new Event(RESERVATIONS_CHANGED_EVENT),
    )

    await Promise.all([
      invalidateNotificationInbox(queryClient),

      invalidateFresh(
        queryClient,
        queryKeys.holidays.lists,
      ),

      invalidateFresh(
        queryClient,
        queryKeys.holidays.previews,
      ),

      invalidateFresh(
        queryClient,
        queryKeys.holidays.cancelPreviews,
      ),
    ])
  }

  const create = useMutation({
    mutationKey: [
      ...queryKeys.holidays.all,
      'create',
    ],

    mutationFn: (payload: CreateHolidayPayload) =>
      scope.run((signal) =>
        api<unknown>('/menus/holidays', {
          method: 'POST',
          body: JSON.stringify(payload),
          signal,
        }),
      ),

    onSuccess: synchronizeAfterMutation,

    retry: false,
    networkMode: 'always',
  })

  const cancel = useMutation({
    mutationKey: [
      ...queryKeys.holidays.all,
      'cancel',
    ],

    mutationFn: (id: number) =>
      scope.run((signal) =>
        api<CancelHolidayResponse>(
          `/menus/holidays/${id}/cancel`,
          {
            method: 'POST',
            signal,
          },
        ),
      ),

    onSuccess: synchronizeAfterMutation,

    retry: false,
    networkMode: 'always',
  })

  return {
    create,
    cancel,
  }
}
