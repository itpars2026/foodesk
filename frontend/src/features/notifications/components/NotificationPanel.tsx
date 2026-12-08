import { Bell } from 'lucide-react'

import type {
  useNotificationBell,
} from '@/features/notifications/hooks/useNotificationBell'

import NotificationItem from './NotificationItem'
import NotificationPanelHeader from './NotificationPanelHeader'

type NotificationPanelProps = Pick<
  ReturnType<typeof useNotificationBell>,
  | 'panelRef'
  | 'panelPosition'
  | 'items'
  | 'error'
  | 'readNotification'
  | 'unreadCount'
  | 'loading'
  | 'inboxMutating'
  | 'listFailed'
  | 'refreshNotifications'
  | 'readAll'
>

export default function NotificationPanel({
  panelRef,
  panelPosition,
  items,
  error,
  readNotification,
  unreadCount,
  loading,
  inboxMutating,
  listFailed,
  refreshNotifications,
  readAll,
}: NotificationPanelProps) {
  return (
    <section
              ref={panelRef}
              tabIndex={-1}
              role="dialog"
              aria-label="اعلان‌های سامانه"
              className="fixed z-50 flex flex-col overflow-hidden rounded-xl border border-line bg-surface text-ink shadow-xl"
              style={{
                top: panelPosition.top,
                left: panelPosition.left,
                width: panelPosition.width,
                maxHeight: `calc(100dvh - ${panelPosition.top + 12}px)`,
              }}
            >
              <NotificationPanelHeader
      unreadCount={unreadCount}
      loading={loading}
      inboxMutating={inboxMutating}
      listFailed={listFailed}
      refreshNotifications={refreshNotifications}
      readAll={readAll}
    />

              {error && (
                <p role="alert" className="mx-3 mt-3 rounded-lg bg-raised p-3 text-xs text-negative">
                  {error}
                </p>
              )}

              <div className="min-h-0 flex-1 overflow-y-auto">
                {loading ? (
                  <p className="p-6 text-center text-sm text-muted">
                    در حال دریافت اعلان‌ها...
                  </p>
                ) : listFailed ? (
                  <div className="px-4 py-6 text-center">
                    <button
                      type="button"
                      onClick={() => void refreshNotifications()}
                      className="rounded-lg border border-line px-4 py-2 text-xs text-accent hover:bg-raised"
                    >
                      تلاش مجدد
                    </button>
                  </div>
                ) : items.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 px-4 py-9 text-center text-muted">
                    <Bell size={26} aria-hidden="true" />
                    <p className="text-sm">اعلانی برای نمایش وجود ندارد.</p>
                  </div>
                ) : (
                  <ul className="m-0 list-none p-0">
                    {items.map((item) => (
                      <NotificationItem
                        key={item.id}
                        item={item}
                        inboxMutating={inboxMutating}
                        readNotification={readNotification}
                      />
                    ))}
                  </ul>
                )}
              </div>
            </section>
  )
}
