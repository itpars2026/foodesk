import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api/client'
import type {
  NotificationListResponse,
  NotificationUnreadCount,
} from '../../api/types'

import { queryKeys } from '../../app/queryKeys'

export type TargetRole = {
  name: string
}

export const notificationQueries = {
  list: () =>
    queryOptions({
      queryKey: queryKeys.notifications.list,

      queryFn: ({ signal }) =>
        api<NotificationListResponse>(
          '/notifications',
          { signal },
        ),

      staleTime: 30_000,
      gcTime: 300_000,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),

  unread: () =>
    queryOptions({
      queryKey: queryKeys.notifications.unread,

      queryFn: ({ signal }) =>
        api<NotificationUnreadCount>(
          '/notifications/unread-count',
          { signal },
        ),

      staleTime: 30_000,
      gcTime: 300_000,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    }),

  roles: () =>
    queryOptions({
      queryKey: queryKeys.notifications.roles,

      queryFn: ({ signal }) =>
        api<TargetRole[]>(
          '/notifications/manage/roles',
          { signal },
        ),

      staleTime: 5 * 60_000,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),
}
