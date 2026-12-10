import { CalendarOff } from 'lucide-react'

import JalaliDatePicker from '@/components/ui/JalaliDatePicker'
import HolidayImpactPreview from './HolidayImpactPreview'

import type {
  useHolidayManagement,
} from '@/features/holidays/hooks/useHolidayManagement'

type HolidayCreateFormProps = Pick<
  ReturnType<typeof useHolidayManagement>,
  | 'date'
  | 'description'
  | 'updateDate'
  | 'updateDescription'
  | 'busy'
  | 'exists'
  | 'preview'
  | 'handlePreview'
  | 'handleConfirm'
  | 'setPreview'
  | 'error'
  | 'notice'
>

export default function HolidayCreateForm(
  props: HolidayCreateFormProps,
) {
  const {
    date,
    description,
    updateDate,
    updateDescription,
    busy,
    exists,
    preview,
    handlePreview,
    handleConfirm,
    setPreview,
    error,
    notice,
  } = props

  return (
<section className="grid gap-3 rounded-xl border border-line bg-raised p-4">
          <h2 className="m-0 flex items-center gap-2 text-base font-semibold text-ink">
            <CalendarOff size={20} />
            ثبت تعطیلی جدید
          </h2>

          <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
            <legend className="mb-2 text-sm font-medium text-ink">
              تاریخ تعطیلی
            </legend>
            <JalaliDatePicker
              value={date}
              onChange={updateDate}
              required
            />
          </fieldset>

          <label className="grid gap-2 text-sm font-medium text-ink">
            دلیل تعطیلی
            <textarea
              className="min-h-24 w-full rounded-lg border border-line bg-surface p-3 text-ink"
              maxLength={255}
              value={description}
              onChange={(event) => {
                updateDescription(event.target.value)
              }}
              disabled={busy}
              placeholder="مثلاً تعطیلی سازمان به دلیل شرایط اضطراری"
            />
          </label>

          {(exists || preview?.is_holiday) && (
            <p className="m-0 text-sm text-amber-700 dark:text-amber-300">
              این تاریخ قبلاً تعطیل اعلام شده است.
            </p>
          )}

          <button
            type="button"
            onClick={() => void handlePreview()}
            disabled={busy || exists || !date || !description.trim()}
            className="min-h-11 w-full justify-self-center mx-auto rounded-lg bg-accent px-5 py-2 text-sm font-semibold text-[var(--accent-contrast)] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9 sm:w-fit! sm:mx-auto"
          >
            {busy ? 'در حال بررسی...' : 'بررسی رزروهای تحت تأثیر'}
          </button>

          {preview && (
            <HolidayImpactPreview
              preview={preview}
              busy={busy}
              handleConfirm={handleConfirm}
              setPreview={setPreview}
            />
          )}

          {error && <p role="alert" className="m-0 text-sm text-red-600">{error}</p>}
          {notice && <p role="status" className="m-0 text-sm text-green-700 dark:text-green-300">{notice}</p>}
        </section>
  )
}
