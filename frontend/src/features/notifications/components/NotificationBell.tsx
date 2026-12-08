import { Bell } from 'lucide-react'
import { createPortal } from 'react-dom'

import {
  useNotificationBell,
} from '@/features/notifications/hooks/useNotificationBell'

import NotificationPanel from './NotificationPanel'

export default function NotificationBell() {
  const {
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
  } = useNotificationBell()

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        ref={bellButtonRef}
        type="button"
        onClick={togglePanel}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-ink transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        aria-label={
          unreadCount > 0
            ? `اعلان‌ها، ${unreadCount} خوانده‌نشده`
            : 'اعلان‌ها'
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        title="اعلان‌ها"
      >
        <Bell size={19} aria-hidden="true" />

        {unreadCount > 0 && (
          <span
            className="absolute -top-1 -end-1 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-negative px-1 text-[10px] font-bold leading-none text-white"
            aria-hidden="true"
          >
            {unreadCount > 99 ? '۹۹+' : unreadCount.toLocaleString('fa-IR')}
          </span>
        )}
      </button>

      {open && createPortal(
        <NotificationPanel
  panelRef={panelRef}
  panelPosition={panelPosition}
  items={items}
  error={error}
  readNotification={readNotification}
  unreadCount={unreadCount}
  loading={loading}
  inboxMutating={inboxMutating}
  listFailed={listFailed}
  refreshNotifications={refreshNotifications}
  readAll={readAll}
/>,
        document.body,
      )}
    </div>
  )
}
