import type { HolidayCancelPreview } from '@/features/holidays/types'

import {
  formatNumber,
  formatHolidayDate,
} from '@/features/holidays/formatting'

type HolidayCancellationConfirmationProps = {
  cancelPreview: HolidayCancelPreview
  busy: boolean
  handleConfirmCancellation: () => Promise<void>
  setCancelPreview: (value: null) => void
}

export default function HolidayCancellationConfirmation({
  cancelPreview,
  busy,
  handleConfirmCancellation,
  setCancelPreview,
}: HolidayCancellationConfirmationProps) {
  return (
<section className="grid gap-3 rounded-xl border border-red-600 p-4">
              <h3 className="m-0 text-base font-semibold text-ink">
                تأیید لغو تعطیلی
              </h3>
              <p className="m-0 text-sm text-ink">
                {formatHolidayDate(cancelPreview.date)}
              </p>
              <p className="m-0 text-sm text-muted">
                رزروهای قابل‌بازیابی: {formatNumber(cancelPreview.reservation_count)}
              </p>
              <p className="m-0 text-sm text-muted">
                کارکنان متأثر: {formatNumber(cancelPreview.affected_users)}
              </p>
              <p className="m-0 text-sm text-muted">
                مبلغ بازگشتی به گزارش مالی: {formatNumber(cancelPreview.total_toman)} تومان
              </p>
              <p className="m-0 text-sm text-ink">
                با تأیید، رزروهای لغوشده به علت همین تعطیلی با اطلاعات قبلی
                بازیابی می‌شوند. مقادیر نهایی ممکن است نسبت به پیش‌نمایش تغییر کنند.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmCancellation()}
                  className="min-h-11 rounded-lg bg-red-700 px-4 font-semibold text-white disabled:opacity-50"
                >
                  تأیید لغو تعطیلی
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setCancelPreview(null)}
                  className="min-h-11 rounded-lg border border-line px-4 text-ink"
                >
                  انصراف از لغو
                </button>
              </div>
            </section>
  )
}
