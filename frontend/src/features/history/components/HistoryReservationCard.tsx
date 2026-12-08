import type { Reservation } from '@/api/types'
import { formatDate } from '@/utils/date'
import { formatMoney, formatNumber } from '@/utils/format'

import HistoryReservationVersion from './HistoryReservationVersion'

type HistoryReservationCardProps = {
  reservation: Reservation
}

export default function HistoryReservationCard({
  reservation,
}: HistoryReservationCardProps) {
  return (
<article
                    className="min-w-0 py-5"

                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-col gap-2">
                        <span className="text-xs text-muted">
                          {formatDate(reservation.menu_date)}
                        </span>
                        <strong className="text-sm text-ink">
                          {reservation.food_name}
                        </strong>
                        <span className={
                          reservation.status === 'res'
                            ? 'text-xs font-semibold text-positive'
                            : 'text-xs font-semibold text-muted'
                        }>
                          {reservation.status === 'res'
                            ? 'رزرو فعال'
                            : 'لغو شده'}
                        </span>
                      </div>

                      <div className="flex min-w-0 flex-col items-start gap-2">
                        <strong className="whitespace-nowrap text-sm text-ink">
                          {formatMoney(reservation.total_price)}
                        </strong>

                        {reservation.status === 'res' &&
                          reservation.current_item &&
                          !reservation.current_item.is_cancelled && (
                            <div className="grid gap-1 rounded-lg bg-raised px-3 py-2 text-xs text-muted">
                              <span>
                                ساختمان {reservation.current_item.building_number_snapshot
                                  ?? reservation.current_item.building
                                  ?? 'ثبت‌نشده'}
                              </span>
                              <span>
                                غذای اصلی: {formatMoney(
                                  reservation.current_item.food_price *
                                  reservation.current_item.food_quantity,
                                )}
                              </span>
                            </div>
                          )}
                      </div>
                    </div>

                    <details className="mt-3 rounded-xl border border-line px-3 py-3">
                      <summary className="cursor-pointer text-sm font-semibold text-accent">
                        جزئیات و سوابق (
                        {formatNumber(reservation.history.length)} نسخه)
                      </summary>

                      <ol className="m-0 mt-3 list-none p-0">
                        {reservation.history.map((item) => (
                          <HistoryReservationVersion item={item} key={item.id} />
                        ))}
                      </ol>
                    </details>
                  </article>
  )
}
