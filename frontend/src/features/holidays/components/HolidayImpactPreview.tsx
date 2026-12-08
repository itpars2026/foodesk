import { AlertTriangle } from 'lucide-react'

import { formatNumber } from '@/features/holidays/formatting'
import type { HolidayPreview } from '@/features/holidays/types'

type HolidayImpactPreviewProps = {
  preview: HolidayPreview
  busy: boolean
  handleConfirm: () => Promise<void>
  setPreview: (value: null) => void
}

export default function HolidayImpactPreview({
  preview,
  busy,
  handleConfirm,
  setPreview,
}: HolidayImpactPreviewProps) {
  return (
<div className="grid gap-3 rounded-xl border border-line bg-surface p-4">
              <div className="flex items-center gap-2 font-semibold text-ink">
                <AlertTriangle size={20} />
                تأیید نهایی تعطیلی
              </div>

              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-muted">رزروهای فعال</dt>
                  <dd className="m-0 font-bold text-ink">
                    {formatNumber(preview.reservation_count)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">کارکنان متأثر</dt>
                  <dd className="m-0 font-bold text-ink">
                    {formatNumber(preview.affected_users)}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted">مبلغ حذف‌شونده از تسویه ماهانه</dt>
                  <dd className="m-0 font-bold text-ink">
                    {formatNumber(preview.total_toman)} تومان
                  </dd>
                </div>
              </dl>

              <p className="m-0 text-sm leading-7 text-muted">
                با تأیید، تمامی رزروهای فعال این تاریخ لغو خواهند شد.
                تعداد و مبلغ نهایی ممکن است نسبت به پیش‌نمایش تغییر کند.
                اگر تعطیلی مربوط به تاریخ گذشته بعداً لغو شود،
                رزروهای خودکار لغوشده با اطلاعات و قیمت‌های تاریخی بازیابی خواهند شد.
              </p>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy || preview.is_holiday}
                  onClick={() => void handleConfirm()}
                  className="min-h-11 rounded-lg bg-red-700 px-4 font-semibold text-white disabled:opacity-50"
                >
                  تأیید و ثبت تعطیلی
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPreview(null)}
                  className="min-h-11 rounded-lg border border-line px-4 text-ink"
                >
                  انصراف
                </button>
              </div>
            </div>
  )
}
