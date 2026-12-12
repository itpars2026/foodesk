import { useState } from 'react'
import type { FormEvent } from 'react'
import type { EmployeeSearchResult } from '../api'

export default function EmployeeViewerRoleControl({ employee, busy, onSave }: {
  employee: EmployeeSearchResult
  busy: boolean
  onSave: (enabled: boolean) => Promise<void>
}) {
  const [confirmed, setConfirmed] = useState(false)
  const enabled = employee.roles.includes('Viewer')
  const disabled = busy || !employee.capabilities.can_manage_viewer_role || !employee.roles.includes('Employee')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled || !confirmed) return
    setConfirmed(false)
    void onSave(!enabled)
  }

  return (
    <form aria-label="مدیریت نقش Viewer" onSubmit={submit} className="flex flex-col gap-1.5">
      <p className="text-muted">نقش کارمند (Employee) حفظ می‌شود. دسترسی گزارش‌های مدیریتی مرتبط با Viewer تغییر می‌کند.</p>
      <p>وضعیت Viewer: {enabled ? 'فعال' : 'غیرفعال'}</p>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={confirmed} disabled={disabled} onChange={event => setConfirmed(event.target.checked)} />
        {enabled ? 'حذف نقش Viewer را تأیید می‌کنم' : 'افزودن نقش Viewer را تأیید می‌کنم'}
      </label>
      <button type="submit" disabled={disabled || !confirmed} className={`min-h-11 self-start rounded-lg px-4 text-sm font-semibold disabled:opacity-50 ${enabled ? 'border border-line bg-surface text-negative hover:not-disabled:bg-raised' : 'bg-coral text-slate-950 hover:not-disabled:brightness-95'}`}>
        {enabled ? 'حذف نقش Viewer' : 'افزودن نقش Viewer'}
      </button>
    </form>
  )
}
