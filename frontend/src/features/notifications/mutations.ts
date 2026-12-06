import {
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import { api } from '../../api/client'

import type {
  NotificationItem,
  NotificationReadAllResponse,
} from '../../api/types'

import { queryKeys } from '../../app/queryKeys'
import {
  useSessionMutationScope,
} from '../../app/sessionMutationScope'

import {
  invalidateNotificationInbox,
} from './invalidation'

export type CreateNotificationPayload = {
  title: string
  message: string
  notification_type: NotificationItem['notification_type']
  send_to_all: boolean
  role_names?: string[]
}

export type CreateNotificationResponse = {
  id: number
  title: string
  recipient_count: number
  send_to_all: boolean
  role_names: string[]
}

export function useNotificationMutations() {
  const queryClient = useQueryClient()
  const scope = useSessionMutationScope()

  async function synchronizeInbox() {
    if (!scope.isActive()) return

    await invalidateNotificationInbox(
      queryClient,
    )
  }

  const read = useMutation({
    mutationKey: [
      ...queryKeys.notifications.inbox,
      'read',
    ],

    mutationFn: (id: number) =>
      scope.run((signal) =>
        api<NotificationItem>(
          `/notifications/${id}/read`,
          {
            method: 'POST',
            signal,
          },
        ),
      ),

    onSuccess: synchronizeInbox,

    retry: false,
    networkMode: 'always',
  })

  const readAll = useMutation({
    mutationKey: [
      ...queryKeys.notifications.inbox,
      'read-all',
    ],

    mutationFn: () =>
      scope.run((signal) =>
        api<NotificationReadAllResponse>(
          '/notifications/read-all',
          {
            method: 'POST',
            signal,
          },
        ),
      ),

    onSuccess: synchronizeInbox,

    retry: false,
    networkMode: 'always',
  })

  const create = useMutation({
    mutationKey: [
      ...queryKeys.notifications.management,
      'create',
    ],

    mutationFn: (
      payload: CreateNotificationPayload,
    ) =>
      scope.run((signal) =>
        api<CreateNotificationResponse>(
          '/notifications/manage',
          {
            method: 'POST',
            body: JSON.stringify(payload),
            signal,
          },
        ),
      ),

    onSuccess: synchronizeInbox,

    retry: false,
    networkMode: 'always',
  })

  return {
    read,
    readAll,
    create,
  }
}
