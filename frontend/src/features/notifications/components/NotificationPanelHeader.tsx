import {
  Bell,
  CheckCheck,
  RefreshCw,
} from 'lucide-react'

import type {
  useNotificationBell,
} from '@/features/notifications/hooks/useNotificationBell'

type NotificationPanelHeaderProps = Pick<
  ReturnType<typeof useNotificationBell>,
  | 'unreadCount'
  | 'loading'
  | 'inboxMutating'
  | 'listFailed'
  | 'refreshNotifications'
  | 'readAll'
>

export default function NotificationPanelHeader({
  unreadCount,
  loading,
  inboxMutating,
  listFailed,
  refreshNotifications,
  readAll,
}: NotificationPanelHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                <div className="flex items-center gap-2">
                  <Bell size={17} aria-hidden="true" />
                  <strong className="text-sm">اعلان‌ها</strong>
                  {unreadCount > 0 && (
                    <span className="text-xs text-muted">
                      {unreadCount.toLocaleString('fa-IR')} خوانده‌نشده
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void refreshNotifications()}
                    disabled={loading || inboxMutating}
                    aria-label="به‌روزرسانی اعلان‌ها"
                    title="به‌روزرسانی"
                    className="rounded-md p-1.5 text-muted hover:bg-raised disabled:opacity-50"
                  >
                    <RefreshCw size={16} aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void readAll()}
                    disabled={inboxMutating || loading || listFailed || unreadCount === 0}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-accent hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <CheckCheck size={15} aria-hidden="true" />
                    خواندن همه
                  </button>
                </div>
              </div>
  )
}
