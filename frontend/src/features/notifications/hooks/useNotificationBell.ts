import { useEffect, useRef, useState } from 'react'

import {
  useIsMutating,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { queryKeys } from '@/app/queryKeys'
import { invalidateFresh } from '@/app/queryInvalidation'
import { useSessionLifecycle } from '@/hooks/useSessionLifecycle'
import { notificationQueries } from '@/features/notifications/queries'
import { useNotificationMutations } from '@/features/notifications/mutations'
import type { NotificationItem } from '@/api/types'

export function useNotificationBell() {
  const queryClient = useQueryClient()
  const { scope, canUpdateUI } = useSessionLifecycle()
  const mutations = useNotificationMutations()

  const containerRef = useRef<HTMLDivElement>(null)
  const bellButtonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const [panelPosition, setPanelPosition] = useState({
    top: 0,
    left: 12,
    width: 350,
  })
  const mutationInProgress = useRef(false)
  const [open, setOpen] = useState(false)
  const [mutationError, setMutationError] = useState('')

  const listQuery = useQuery({
    ...notificationQueries.list(),
    enabled: open,
    subscribed: open,
  })

  const unreadQuery = useQuery(
    notificationQueries.unread(),
  )

  const unreadCount =
    unreadQuery.data?.unread_count ?? 0

  const items = listQuery.data?.results ?? []

  const inboxMutating = useIsMutating({
    mutationKey: queryKeys.notifications.inbox,
  }) > 0

  const loading =
    listQuery.isPending || listQuery.isFetching

  const error = mutationError || (
    listQuery.isError
      ? 'دریافت اعلان‌ها انجام نشد. دوباره تلاش کنید.'
      : unreadQuery.isError
        ? 'دریافت تعداد اعلان‌های خوانده‌نشده انجام نشد.'
        : ''
  )


  function updatePanelPosition() {
    const rect = bellButtonRef.current?.getBoundingClientRect()
    if (!rect) return

    const width = Math.min(350, window.innerWidth - 24)
    const left = Math.max(
      12,
      Math.min(rect.right - width, window.innerWidth - width - 12),
    )

    setPanelPosition({
      top: rect.bottom + 10,
      left,
      width,
    })
  }

  useEffect(() => {
    if (!open) return

    panelRef.current?.focus()

    window.addEventListener('resize', updatePanelPosition)
    window.addEventListener('scroll', updatePanelPosition, true)

    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target) &&
        !panelRef.current?.contains(event.target)
      ) {
        setOpen(false)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        bellButtonRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleEscape)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleEscape)
      window.removeEventListener('resize', updatePanelPosition)
      window.removeEventListener('scroll', updatePanelPosition, true)
    }
  }, [open])

  async function refreshNotifications() {
    if (
      mutationInProgress.current ||
      queryClient.isMutating({
        mutationKey: queryKeys.notifications.inbox,
      }) > 0
    ) return

    setMutationError('')

    await Promise.all([
      invalidateFresh(
        queryClient,
        queryKeys.notifications.list,
        true,
      ),
      invalidateFresh(
        queryClient,
        queryKeys.notifications.unread,
        true,
      ),
    ])
  }

  function togglePanel() {
    if (open) {
      setOpen(false)
      return
    }

    updatePanelPosition()
    setMutationError('')
    setOpen(true)

    void queryClient.fetchQuery(
      notificationQueries.unread(),
    ).catch(() => {
      // The query exposes its own error state.
    })
  }

  function canMutate() {
    return (
      scope.isActive() &&
      !mutationInProgress.current &&
      queryClient.isMutating({
        mutationKey: queryKeys.notifications.inbox,
      }) === 0
    )
  }

  function checkRefreshResult() {
    const listState = queryClient.getQueryState(
      queryKeys.notifications.list,
    )

    const unreadState = queryClient.getQueryState(
      queryKeys.notifications.unread,
    )

    if (
      listState?.status === 'error' ||
      unreadState?.status === 'error'
    ) {
      setMutationError(
        'عملیات انجام شد، اما تازه‌سازی اعلان‌ها ناموفق بود. لطفاً فهرست را تازه‌سازی کنید.',
      )
    }
  }

  async function readNotification(notification: NotificationItem) {
    if (
      notification.is_read ||
      listQuery.isError ||
      !canMutate()
    ) return

    mutationInProgress.current = true
    setMutationError('')

    try {
      await mutations.read.mutateAsync(
        notification.id,
      )

      if (canUpdateUI()) {
        checkRefreshResult()
      }
    } catch {
      if (canUpdateUI()) {
        setMutationError(
          'ثبت وضعیت خوانده‌شدن انجام نشد.',
        )
      }
    } finally {
      mutationInProgress.current = false
    }
  }

  async function readAll() {
    if (
      unreadCount === 0 ||
      listQuery.isError ||
      !canMutate()
    ) return

    mutationInProgress.current = true
    setMutationError('')

    try {
      await mutations.readAll.mutateAsync()

      if (canUpdateUI()) {
        checkRefreshResult()
      }
    } catch {
      if (canUpdateUI()) {
        setMutationError(
          'خواندن همه اعلان‌ها انجام نشد.',
        )
      }
    } finally {
      mutationInProgress.current = false
    }
  }

  const listFailed = listQuery.isError

  return {
    containerRef,
    bellButtonRef,
    panelRef,
    panelPosition,
    open,
    unreadCount,
    items,
    inboxMutating,
    loading,
    error,
    listFailed,
    togglePanel,
    refreshNotifications,
    readNotification,
    readAll,
  }
}
