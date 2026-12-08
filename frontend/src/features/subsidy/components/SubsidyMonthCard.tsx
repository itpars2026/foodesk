import { Save } from 'lucide-react'
import type { Dispatch, SetStateAction } from 'react'
import type { SubsidyPreferenceMonth } from '@/api/types'
import { monthNames, monthKey, readableDeadline } from '@/features/subsidy/formatting'

type Props = {
  month: SubsidyPreferenceMonth
  index: number
  checked: boolean
  busy: boolean
  savingKey: string | null
  successKey: string | null
  setChoices: Dispatch<SetStateAction<Record<string, boolean>>>
  setError: Dispatch<SetStateAction<string>>
  setSuccessKey: Dispatch<SetStateAction<string | null>>
  setPendingMonth: Dispatch<SetStateAction<SubsidyPreferenceMonth | null>>
}

export default function SubsidyMonthCard({
  month,
  index,
  checked,
  busy,
  savingKey,
  successKey,
  setChoices,
  setError,
  setSuccessKey,
  setPendingMonth,
}: Props) {
  const key = monthKey(month)
  const changed = checked !== month.receive_subsidy

  return (
    <div className="rounded-lg border border-line bg-raised/50 p-4">
      <p className="mb-3 text-sm font-bold text-ink">
        {index === 0 ? 'ماه جاری' : 'ماه آینده'} — {monthNames[month.jalali_month - 1]} {month.jalali_year.toLocaleString('fa-IR', { useGrouping: false })}
      </p>
      <label className="flex cursor-pointer items-center gap-3 text-sm text-ink has-[:disabled]:cursor-not-allowed">
        <input
          type="checkbox"
          checked={checked}
          disabled={!month.can_change || busy}
          onChange={(event) => {
            setChoices((current) => ({ ...current, [key]: event.target.checked }))
            setError('')
            setSuccessKey(null)
          }}
          className="size-5 shrink-0 accent-[var(--accent)] disabled:opacity-60"
        />
        دریافت یارانه غذا
      </label>
      <p className="mt-2 text-xs leading-6 text-muted">
        {checked ? 'وضعیت انتخابی: دریافت یارانه' : 'وضعیت انتخابی: پرداخت آزاد'}
      </p>
      <p className="mt-2 text-xs leading-6 text-muted">
        {month.can_change ? `آخرین مهلت تغییر: ${readableDeadline(month.deadline)}` : 'مهلت تغییر این ماه به پایان رسیده است.'}
      </p>
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          disabled={!month.can_change || !changed || busy}
          onClick={() => {
            setError('')
            setPendingMonth(month)
          }}
          className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-[var(--accent-contrast)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Save aria-hidden="true" size={16} />
          {savingKey === key ? 'در حال ذخیره…' : 'ذخیره تغییرات'}
        </button>
      </div>
      {successKey === key && <p role="status" className="mt-2 text-sm text-positive">انتخاب این ماه ذخیره شد.</p>}
    </div>
  )
}
