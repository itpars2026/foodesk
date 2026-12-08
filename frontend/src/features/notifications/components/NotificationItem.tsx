import {
  Info,
  AlertTriangle,
  Clock3,
} from 'lucide-react'

import type {
  NotificationItem as NotificationRecord,
} from '@/api/types'

const NOTIFICATION_ICONS = {
  warning: AlertTriangle,
  reminder: Clock3,
  info: Info,
}

type NotificationItemProps = {
  item: NotificationRecord
  inboxMutating: boolean
  readNotification: (
    item: NotificationRecord,
  ) => Promise<void>
}

export default function NotificationItem({
  item,
  inboxMutating,
  readNotification,
}: NotificationItemProps) {
  const Icon = NOTIFICATION_ICONS[item.notification_type] ?? Info

  return (
    <li className="border-b border-line last:border-b-0">
                          <button
                            type="button"
                            disabled={inboxMutating}
                            onClick={() => void readNotification(item)}
                            className={`flex w-full items-start gap-3 px-4 py-3 text-right transition-colors hover:bg-raised disabled:cursor-default ${
                              item.is_read ? '' : 'bg-accent-soft/40'
                            }`}
                          >
                            <Icon
                              size={18}
                              className="mt-0.5 shrink-0 text-accent"
                              aria-hidden="true"
                            />

                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-2">
                                <strong className="text-sm font-semibold">
                                  {item.title}
                                </strong>

                                {!item.is_read && (
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-full bg-accent"
                                    aria-label="خوانده‌نشده"
                                  />
                                )}
                              </span>

                              <span className="mt-1 block whitespace-pre-line text-xs leading-6 text-muted">
                                {item.message}
                              </span>

                              <span className="mt-1 block text-[11px] text-muted">
                                {new Date(item.starts_at).toLocaleDateString(
                                  'fa-IR-u-ca-persian',
                                  { dateStyle: 'medium' },
                                )}
                              </span>
                            </span>
                          </button>
                        </li>
  )
}
