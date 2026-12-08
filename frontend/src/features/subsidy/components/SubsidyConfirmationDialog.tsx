import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { SubsidyPreferenceMonth } from '@/api/types'
import { monthNames, monthKey } from '@/features/subsidy/formatting'

type Props = {
  dialogRef: RefObject<HTMLDialogElement | null>
  pendingMonth: SubsidyPreferenceMonth | null
  choices: Record<string, boolean>
  savingKey: string | null
  error: string
  confirmationBlocked: boolean
  setPendingMonth: Dispatch<SetStateAction<SubsidyPreferenceMonth | null>>
  setError: Dispatch<SetStateAction<string>>
  saveMonth: (month: SubsidyPreferenceMonth) => Promise<void>
}

export default function SubsidyConfirmationDialog({
  dialogRef,
  pendingMonth,
  choices,
  savingKey,
  error,
  confirmationBlocked,
  setPendingMonth,
  setError,
  saveMonth,
}: Props) {
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="subsidy-confirm-title"
      aria-describedby="subsidy-confirm-description"
      onCancel={(event) => {
        if (savingKey !== null) event.preventDefault()
      }}
      onClose={() => {
        if (savingKey === null) {
          setPendingMonth(null)
          setError('')
        }
      }}
      className="fixed inset-0 m-auto w-[calc(100%-32px)] max-w-[440px] rounded-2xl border border-line bg-surface p-5 text-ink shadow-2xl backdrop:bg-black/50 sm:p-6"
      dir="rtl"
    >
      {pendingMonth && (
        <div className="space-y-4">
          <h2 id="subsidy-confirm-title" className="text-lg font-bold">
            تأیید تغییر وضعیت یارانه
          </h2>
          <p id="subsidy-confirm-description" className="text-sm leading-7 text-muted">
            آیا از تغییر وضعیت یارانه غذا برای این ماه اطمینان دارید؟
          </p>

          <div className="space-y-3 rounded-xl border border-line bg-raised/50 p-4 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted">ماه</span>
              <strong>
                {monthNames[pendingMonth.jalali_month - 1]}{' '}
                {pendingMonth.jalali_year.toLocaleString('fa-IR', { useGrouping: false })}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted">وضعیت فعلی</span>
              <strong>
                {pendingMonth.receive_subsidy ? 'دریافت یارانه' : 'پرداخت آزاد'}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted">وضعیت جدید</span>
              <strong>
                {(choices[monthKey(pendingMonth)] ?? pendingMonth.receive_subsidy) ? 'دریافت یارانه' : 'پرداخت آزاد'}
              </strong>
            </div>
          </div>

          {error && <p role="alert" className="text-sm text-negative">{error}</p>}

          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              disabled={savingKey !== null}
              onClick={() => setPendingMonth(null)}
              className="min-h-10 rounded-lg border border-line px-4 text-sm font-semibold disabled:opacity-50"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={
                savingKey !== null ||
                confirmationBlocked
              }
              onClick={() => void saveMonth(pendingMonth)}
              className="min-h-10 rounded-lg bg-accent px-4 text-sm font-semibold text-[var(--accent-contrast)] disabled:opacity-50"
            >
              {savingKey !== null ? 'در حال ذخیره…' : 'تأیید و ذخیره'}
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
