import { formatDate } from '@/utils/date'
import { formatNumber as number } from '@/utils/format'
import type { ReportDateRange } from '@/features/reports/types'

type ReportSummaryProps = {
  appliedRange: ReportDateRange
  totalReservations: number
}

export default function ReportSummary({
  appliedRange,
  totalReservations,
}: ReportSummaryProps) {
  return (
<div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="m-0 text-xl font-bold text-ink">ساختمان‌ها</h2>
              <p className="mt-2 text-sm text-muted">
                برای مشاهده جزئیات روزانه، روی ردیف هر ساختمان کلیک کن.
              </p>
              <p className="mt-1 text-xs text-muted">
                بازه گزارش: {formatDate(appliedRange.from)}
                {' تا '}
                {formatDate(appliedRange.to)}
              </p>
            </div>

            <div className="rounded-lg border border-line bg-surface px-4 py-3 text-sm text-muted">
              مجموع رزروها:{' '}
              <strong className="text-ink">{number(totalReservations)}</strong>
            </div>
          </div>
  )
}
