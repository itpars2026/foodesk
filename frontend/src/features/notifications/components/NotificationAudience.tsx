import type {
  useNotificationManagement,
} from '@/features/notifications/hooks/useNotificationManagement'

const roleLabels: Record<string, string> = {
  Employee: 'کارمند',
  hrFood: 'مسئول تغذیه',
  Viewer: 'مشاهده‌گر',
}

type NotificationAudienceProps = Pick<
  ReturnType<typeof useNotificationManagement>,
  | 'roles'
  | 'sendToAll'
  | 'setSendToAll'
  | 'selectedRoles'
  | 'toggleRole'
> & {
  isSuperAdmin: boolean
}

export default function NotificationAudience({
  isSuperAdmin,
  roles,
  sendToAll,
  setSendToAll,
  selectedRoles,
  toggleRole,
}: NotificationAudienceProps) {
  return (
isSuperAdmin ? (
  <fieldset className="grid gap-3 rounded-xl border border-line bg-surface p-4">
    <legend className="px-2 text-sm font-bold text-ink">
      دریافت‌کنندگان
    </legend>

    <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
      <input
        type="radio"
        name="notification-audience"
        checked={sendToAll}
        onChange={() => setSendToAll(true)}
      />
      تمام کاربران فعال
    </label>

    <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
      <input
        type="radio"
        name="notification-audience"
        checked={!sendToAll}
        onChange={() => setSendToAll(false)}
      />
      نقش‌های مشخص
    </label>

    {!sendToAll && (
      <div className="grid gap-3 border-t border-line pt-3">
        {roles.length === 0 && (
          <p className="text-sm text-muted">
            نقشی برای انتخاب یافت نشد.
          </p>
        )}

        {roles.map((role) => (
          <label
            key={role.name}
            className="flex cursor-pointer items-center gap-2 text-sm text-ink"
          >
            <input
              type="checkbox"
              checked={selectedRoles.includes(role.name)}
              onChange={() => toggleRole(role.name)}
            />
            {roleLabels[role.name] ?? role.name}
          </label>
        ))}
      </div>
    )}
  </fieldset>
) : (
  <p className="m-0 rounded-lg border border-line bg-surface p-3 text-sm text-muted">
    این اعلان برای تمام کاربران فعال سامانه ارسال می‌شود.
  </p>
)
  )
}
