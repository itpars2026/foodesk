import { Bell } from 'lucide-react'
import ErrorMessage from '@/components/ui/ErrorMessage'

import {
  useNotificationManagement,
} from '@/features/notifications/hooks/useNotificationManagement'

import NotificationCreateForm from './NotificationCreateForm'

type NotificationManagementProps = {
  isSuperAdmin: boolean
}

export default function NotificationManagement({
  isSuperAdmin,
}: NotificationManagementProps) {
  const {
    initializing,
    initializationFailed,
    rolesError,
    error,
    success,
    title,
    setTitle,
    message,
    setMessage,
    notificationType,
    setNotificationType,
    submitting,
    createNotification,
    roles,
    sendToAll,
    setSendToAll,
    selectedRoles,
    toggleRole,
  } = useNotificationManagement(isSuperAdmin)

  return (
    <details className="relative min-w-0 rounded-xl border border-line bg-surface">
      <summary className="flex cursor-pointer items-center gap-3 bg-accent-soft px-5 py-5 text-base font-bold text-accent hover:bg-active dark:bg-active">
        <Bell size={19} aria-hidden="true" />
        مدیریت اعلان‌ها
      </summary>

      <div className="grid gap-4 bg-raised p-4">
        <p className="m-0 text-sm leading-7 text-muted">
          اطلاعیه‌های سازمانی را برای کاربران سامانه منتشر کن.
        </p>

        {error && <ErrorMessage message={error} />}

        {rolesError && (
          <ErrorMessage message={rolesError} />
        )}

        {success && (
          <p
            role="status"
            className="rounded-lg border border-line bg-surface p-3 text-sm leading-7 text-ink"
          >
            {success}
          </p>
        )}

        {initializing ? (
          <p role="status" className="text-sm text-muted">
            در حال دریافت اطلاعات دسترسی...
          </p>
        ) : initializationFailed ? (
          <p role="alert" className="text-sm text-muted">
            اطلاعات دسترسی بارگذاری نشد. صفحه را دوباره بارگذاری کن.
          </p>
        ) : (
          <NotificationCreateForm
  isSuperAdmin={isSuperAdmin}
  title={title}
  setTitle={setTitle}
  message={message}
  setMessage={setMessage}
  notificationType={notificationType}
  setNotificationType={setNotificationType}
  submitting={submitting}
  createNotification={createNotification}
  roles={roles}
  sendToAll={sendToAll}
  setSendToAll={setSendToAll}
  selectedRoles={selectedRoles}
  toggleRole={toggleRole}
/>
        )}
      </div>
    </details>
  )
}
