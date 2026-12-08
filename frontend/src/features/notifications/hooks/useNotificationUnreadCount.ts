import { useEffect } from 'react'
import {
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { queryKeys } from '@/app/queryKeys'
import { notificationQueries } from '@/features/notifications/queries'

export function useNotificationUnreadCount() {
  const queryClient = useQueryClient()

  const query = useQuery(
    notificationQueries.unread(),
  )

  useEffect(() => {
    function refreshCount() {
      void queryClient.refetchQueries(
        {
          queryKey: queryKeys.notifications.unread,
          exact: true,
          type: 'active',
        },
        {
          cancelRefetch: false,
        },
      )
    }

    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') {
        refreshCount()
      }
    }

    window.addEventListener(
      'focus',
      refreshCount,
    )

    document.addEventListener(
      'visibilitychange',
      refreshWhenVisible,
    )

    return () => {
      window.removeEventListener(
        'focus',
        refreshCount,
      )

      document.removeEventListener(
        'visibilitychange',
        refreshWhenVisible,
      )
    }
  }, [queryClient])

  return {
    unreadCount: query.data?.unread_count ?? 0,
    unreadLoading: query.isPending,
    unreadError: query.isError,
  }
}
