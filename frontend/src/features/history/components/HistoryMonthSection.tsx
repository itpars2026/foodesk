import { formatMoney, formatNumber } from '@/utils/format'

import type { MonthGroup } from '@/features/history/selectors'
import type { HistorySubsidyStatus } from '@/features/history/types'

import HistoryReservationCard from './HistoryReservationCard'
import HistorySubsidyStatusBadge from './HistorySubsidyStatus'

function MonthlyMetric({
  label,
  value,
  count = false,
}: {
  label: string
  value: number
  count?: boolean
}) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted">{label}</div>
      <strong className="mt-1 block whitespace-nowrap text-sm font-semibold text-ink">
        {count ? formatNumber(value) : formatMoney(value)}
      </strong>
    </div>
  )
}

type HistoryMonthSectionProps = {
  month: MonthGroup
  subsidyEnabled: boolean
  subsidyStatuses: Record<string, HistorySubsidyStatus>
}

export default function HistoryMonthSection({
  month,
  subsidyEnabled,
  subsidyStatuses,
}: HistoryMonthSectionProps) {
  return (
<details
              className="group min-w-0 overflow-hidden rounded-2xl border border-line bg-surface"

            >
              <summary
                aria-label="باز کردن خلاصه ماه"
                className="cursor-pointer list-none p-4 marker:hidden sm:p-5 [&::-webkit-details-marker]:hidden"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="m-0 text-lg font-bold text-ink">
                      {month.label}
                    </h2>
                    <HistorySubsidyStatusBadge
                        month={month}
                        subsidyEnabled={subsidyEnabled}
                        subsidyStatuses={subsidyStatuses}
                      />
                    <p className="mt-1 mb-0 text-xs text-muted">
                      {formatNumber(
                        month.reservations.filter(
                          (reservation) =>
                            reservation.status === 'res' &&
                            reservation.current_item != null &&
                            !reservation.current_item.is_cancelled &&
                            reservation.total_price > 0,
                        ).length,
                      )} رزرو فعال
                    </p>
                  </div>

                  <div className="min-w-0 text-end">
                    <p className="m-0 text-xs text-muted">جمع کل ماه</p>
                    <strong className="mt-1 block whitespace-nowrap text-sm font-bold text-ink sm:text-base">
                      {formatMoney(month.totalAmount)}
                    </strong>
                  </div>
                </div>
              </summary>

              <div className="border-t border-line px-4 py-4 sm:px-5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="min-w-0 text-center">
                    <MonthlyMetric
                      label="غذا"
                      value={month.foodAmount}
                    />
                  </div>

                  <div className="min-w-0 border-s border-line ps-3 text-center">
                    <MonthlyMetric
                      label="مخلفات"
                      value={month.sideAmount + month.drinkAmount}
                    />
                  </div>
                </div>

                <details className="mt-4 border-t border-line pt-3">
                  <summary className="cursor-pointer py-2 text-center text-xs font-semibold text-accent">
                    مشاهده رزروهای ماه
                  </summary>

                  <div className="divide-y divide-line">
                {month.reservations.map((reservation) => (
                  <HistoryReservationCard
                    key={reservation.id}
                    reservation={reservation}
                  />
                ))}
                  </div>
                </details>
              </div>
            </details>
  )
}
