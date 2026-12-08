import { KeyRound } from 'lucide-react'
import type { usePasswordChange } from '@/features/profile/hooks/usePasswordChange'

export default function PasswordChangeForm({ form }: {
  form: ReturnType<typeof usePasswordChange>
}) {
  const {
    oldPassword,
    newPassword,
    confirmPassword,
    setOldPassword,
    setNewPassword,
    setConfirmPassword,
    passwordBusy,
    passwordError,
    passwordSuccess,
    setPasswordError,
    setPasswordSuccess,
    savePassword,
  } = form

  return (
    <form onSubmit={(event) => void savePassword(event)} className="rounded-lg border border-line bg-surface p-4 sm:p-5">
    <div className="flex flex-col gap-4 lg:gap-2">
      {[
        { id: 'current-password', label: 'رمز فعلی', value: oldPassword, setter: setOldPassword, complete: 'current-password' },
        { id: 'new-profile-password', label: 'رمز جدید', value: newPassword, setter: setNewPassword, complete: 'new-password' },
        { id: 'confirm-profile-password', label: 'تکرار رمز جدید', value: confirmPassword, setter: setConfirmPassword, complete: 'new-password' },
      ].map((field) => (
        <div key={field.id} className="flex flex-col gap-2">
          <label htmlFor={field.id} className="text-sm font-semibold text-ink">
            {field.label}
          </label>
          <input
            id={field.id}
            type="password"
            autoComplete={field.complete}
            required
            value={field.value}
            disabled={passwordBusy}
            onChange={(event) => {
              field.setter(event.target.value)
              setPasswordError('')
              setPasswordSuccess('')
            }}
            className="min-h-12 lg:min-h-10 rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent"
          />
        </div>
      ))}
    </div>

    <p className="mt-4 text-xs leading-7 text-muted lg:mt-2">
      رمز جدید باید شرایط امنیتی سامانه را داشته باشد و با کد پرسنلی یکسان نباشد.
    </p>

    {passwordError && (
      <p role="alert" className="mt-3 text-sm text-negative">{passwordError}</p>
    )}
    {passwordSuccess && (
      <p role="status" className="mt-3 text-sm text-positive">{passwordSuccess}</p>
    )}

    <div className="mt-5 flex justify-end lg:mt-3">
      <button
        type="submit"
        disabled={passwordBusy}
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-accent px-5 text-sm font-semibold text-[var(--accent-contrast)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <KeyRound aria-hidden="true" size={17} />
        {passwordBusy ? 'در حال تغییر…' : 'تغییر رمز عبور'}
      </button>
    </div>
    </form>
  )
}
