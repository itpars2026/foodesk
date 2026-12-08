import { Send } from 'lucide-react'

import { buttonClass } from '@/components/ui/buttonStyles'
import type {
  NotificationType,
  useNotificationManagement,
} from '@/features/notifications/hooks/useNotificationManagement'

import NotificationAudience from './NotificationAudience'

const fieldClass =
  'min-h-11 w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink'

type NotificationCreateFormProps = Pick<
  ReturnType<typeof useNotificationManagement>,
  | 'title'
  | 'setTitle'
  | 'message'
  | 'setMessage'
  | 'notificationType'
  | 'setNotificationType'
  | 'submitting'
  | 'createNotification'
  | 'roles'
  | 'sendToAll'
  | 'setSendToAll'
  | 'selectedRoles'
  | 'toggleRole'
> & {
  isSuperAdmin: boolean
}

export default function NotificationCreateForm({
  isSuperAdmin,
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
}: NotificationCreateFormProps) {
  return (
<form
            className="grid gap-4"
            onSubmit={(event) => void createNotification(event)}
          >
            <label className="grid gap-2 text-sm font-semibold text-ink">
              عنوان اعلان
              <input
                className={fieldClass}
                maxLength={200}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="مثلاً اطلاعیه تغییر برنامه غذایی"
                required
                value={title}
              />
            </label>

            <label className="grid gap-2 text-sm font-semibold text-ink">
              متن اعلان
              <textarea
                className={`${fieldClass} min-h-32 resize-y`}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="متن کامل اطلاعیه را وارد کن..."
                required
                rows={5}
                value={message}
              />
            </label>

            <label className="grid gap-2 text-sm font-semibold text-ink">
              نوع اعلان
              <select
                className={fieldClass}
                onChange={(event) =>
                  setNotificationType(
                    event.target.value as NotificationType,
                  )
                }
                value={notificationType}
              >
                <option value="info">اطلاع‌رسانی</option>
                <option value="reminder">یادآوری</option>
                <option value="warning">هشدار</option>
              </select>
            </label>

            <NotificationAudience
  isSuperAdmin={isSuperAdmin}
  roles={roles}
  sendToAll={sendToAll}
  setSendToAll={setSendToAll}
  selectedRoles={selectedRoles}
  toggleRole={toggleRole}
/>

            <div className="flex justify-end">
              <button
                className={buttonClass('primary', '')}
                disabled={
                  submitting ||
                  !title.trim() ||
                  !message.trim() ||
                  (isSuperAdmin &&
                    !sendToAll &&
                    selectedRoles.length === 0)
                }
                type="submit"
              >
                <span className="inline-flex items-center gap-2">
                  <Send size={17} aria-hidden="true" />
                  {submitting ? 'در حال ثبت...' : 'ثبت و انتشار اعلان'}
                </span>
              </button>
            </div>
          </form>
  )
}
