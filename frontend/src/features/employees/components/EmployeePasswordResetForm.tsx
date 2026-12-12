import { useState } from 'react'
import type { FormEvent } from 'react'
import { isNumericOnlyPassword } from '@/utils/password'
import type { EmployeePasswordReset, EmployeeSearchResult } from '../api'

const inputClass = 'min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink lg:min-h-10 disabled:opacity-60'

export default function EmployeePasswordResetForm({ employee, busy, onReset, error }: {
  employee: EmployeeSearchResult
  busy: boolean
  error: string
  onReset: (payload: EmployeePasswordReset) => Promise<void>
}) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const disabled = busy || !employee.capabilities.can_reset_password
  const mismatch = confirmation.length > 0 && password !== confirmation
  const numericOnly = isNumericOnlyPassword(password)
  const canSubmit = !numericOnly && !disabled && confirmed && password.length > 0 && password === confirmation && password.length <= 128

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit) return
    const payload = { new_password: password, confirm_password: confirmation }
    setPassword('')
    setConfirmation('')
    setConfirmed(false)
    void onReset(payload)
  }

  return (
    <form aria-label="بازنشانی رمز عبور" autoComplete="off" onSubmit={submit} className="flex flex-col gap-1.5">
      <p className="text-muted">نشست‌های قبلی کاربر نامعتبر می‌شوند و تغییر رمز در ورود بعدی الزامی است.</p>
      <label className="flex flex-col gap-1.5">رمز عبور موقت جدید
        <input type="password" autoComplete="new-password" maxLength={128} className={inputClass} value={password} disabled={disabled} onChange={event => { setPassword(event.target.value); setConfirmed(false) }} />
      </label>
      <label className="flex flex-col gap-1.5">تکرار رمز عبور موقت
        <input type="password" autoComplete="new-password" maxLength={128} className={inputClass} value={confirmation} disabled={disabled} onChange={event => { setConfirmation(event.target.value); setConfirmed(false) }} />
      </label>
      {numericOnly && <p role="alert" className="text-negative">رمز عبور نباید فقط شامل عدد باشد. لطفاً از ترکیب حروف و اعداد استفاده کنید.</p>}
      {mismatch && <p role="alert" className="text-negative">رمز عبور و تکرار آن یکسان نیستند.</p>}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={confirmed} disabled={disabled} onChange={event => setConfirmed(event.target.checked)} />
        بازنشانی رمز عبور این کاربر را تأیید می‌کنم
      </label>
      {error && <p role="alert" className="whitespace-pre-line text-negative">{error}</p>}
      <button type="submit" disabled={!canSubmit} className="min-h-11 self-start rounded-lg bg-coral px-4 text-sm font-semibold text-slate-950 hover:not-disabled:brightness-95 disabled:opacity-50">بازنشانی رمز عبور کاربر</button>
    </form>
  )
}
