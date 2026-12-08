import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'

import { notificationQueries } from '@/features/notifications/queries'
import { useNotificationMutations } from '@/features/notifications/mutations'
import { useSessionLifecycle } from '@/hooks/useSessionLifecycle'
import { getApiMessage } from '@/utils/errors'
import { formatNumber } from '@/utils/format'

export type NotificationType = 'info' | 'reminder' | 'warning'

export function useNotificationManagement(isSuperAdmin: boolean) {
  const mutations = useNotificationMutations()
  const { scope, canUpdateUI } = useSessionLifecycle()
  const submittingRef = useRef(false)

  const rolesQuery = useQuery({
    ...notificationQueries.roles(),
    enabled: isSuperAdmin,
  })

  const roles = rolesQuery.data ?? []

  const initializing =
    isSuperAdmin && rolesQuery.isPending

  const initializationFailed =
    isSuperAdmin && rolesQuery.isError

  const submitting = mutations.create.isPending
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [notificationType, setNotificationType] =
    useState<NotificationType>('info')
  const [sendToAll, setSendToAll] = useState(true)
  const [selectedRoles, setSelectedRoles] = useState<string[]>([])
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')


  function toggleRole(roleName: string) {
    setSelectedRoles((current) =>
      current.includes(roleName)
        ? current.filter((name) => name !== roleName)
        : [...current, roleName],
    )
  }

  async function createNotification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (
      submitting ||
      submittingRef.current ||
      initializing ||
      initializationFailed ||
      !scope.isActive()
    ) return

    setError('')
    setSuccess('')

    if (isSuperAdmin && !sendToAll && selectedRoles.length === 0) {
      setError('حداقل یک نقش دریافت‌کننده انتخاب کن.')
      return
    }

    submittingRef.current = true

    try {
      const payload = {
        title: title.trim(),
        message: message.trim(),
        notification_type: notificationType,
        send_to_all: isSuperAdmin ? sendToAll : true,
        ...(isSuperAdmin && !sendToAll
          ? { role_names: selectedRoles }
          : {}),
      }

      const result =
        await mutations.create.mutateAsync(payload)

      if (!canUpdateUI()) return

      setSuccess(
        `اعلان «${result.title}» با موفقیت برای ${formatNumber(result.recipient_count)} کاربر ثبت شد.`,
      )

      setTitle('')
      setMessage('')
      setNotificationType('info')
      setSendToAll(true)
      setSelectedRoles([])
    } catch (cause) {
      if (canUpdateUI()) {
        setError(getApiMessage(cause))
      }
    } finally {
      submittingRef.current = false
    }
  }

  const rolesError = initializationFailed
    ? getApiMessage(rolesQuery.error)
    : ''

  return {
    roles,
    initializing,
    initializationFailed,
    rolesError,
    submitting,
    title,
    setTitle,
    message,
    setMessage,
    notificationType,
    setNotificationType,
    sendToAll,
    setSendToAll,
    selectedRoles,
    toggleRole,
    error,
    success,
    createNotification,
  }
}
