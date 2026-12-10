import { CalendarX } from 'lucide-react'
import type { Holiday } from '@/features/holidays/types'

import {
  formatHolidayDate,
  getTehranToday,
} from '@/features/holidays/formatting'

type HolidayRecordCardProps = {
  holiday: Holiday
  busy: boolean
  handleCancelPreview: (holiday: Holiday) => Promise<void>
}

export default function HolidayRecordCard({
  holiday,
  busy,
  handleCancelPreview,
}: HolidayRecordCardProps) {
  return (
<details
                            className={`group overflow-hidden rounded-xl border shadow-sm transition-colors ${
                holiday.is_active
                  ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/20'
                  : 'border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/20'
              }`}
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 [&::-webkit-details-marker]:hidden">
                <div className="min-w-0 flex-1 border-r-2 border-accent pr-3">
                  <p className="m-0 font-bold text-ink">
                    {formatHolidayDate(holiday.date)}
                  </p>
                  <p className="mb-0 mt-1 break-words text-sm text-muted">
                    {holiday.description}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                      holiday.is_active
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'
                        : 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-300'
                    }`}
                  >
                    {holiday.is_active ? 'فعال' : 'لغوشده'}
                  </span>

                  <span
                    aria-hidden="true"
                    className="text-xl text-muted transition-transform group-open:rotate-180"
                  >
                    ⌄
                  </span>
                </div>
              </summary>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface p-3">

                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                  <div className="min-w-0 px-1 py-1">
                    <p className="m-0 text-xs text-muted">ثبت‌کننده</p>

                    {holiday.created_by ? (
                      <>
                        <p className="mb-0 mt-1 font-semibold text-ink">
                          {holiday.created_by.full_name}
                        </p>
                        <p className="mb-0 mt-1 text-sm text-muted">
                          کد پرسنلی: {holiday.created_by.username}
                        </p>
                      </>
                    ) : (
                      <p className="mb-0 mt-1 text-sm text-muted">
                        ثبت‌کننده نامشخص
                      </p>
                    )}
                  </div>

                  {!holiday.is_active && (
                    <div className="w-full rounded-lg border border-rose-200 bg-rose-50/60 px-4 py-2 sm:w-fit sm:min-w-48 dark:border-rose-900/60 dark:bg-rose-950/20">
                      <p className="m-0 text-xs text-muted">
                        اطلاعات لغو
                      </p>

                      <p className="mb-0 mt-1 font-semibold text-ink">
                        لغوکننده: {holiday.cancelled_by?.full_name ?? 'نامشخص'}
                      </p>

                      {holiday.cancelled_at && (
                        <p className="mb-0 mt-2 text-sm text-muted">
                          زمان لغو: {new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                            timeZone: 'Asia/Tehran',
                          }).format(new Date(holiday.cancelled_at))}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {holiday.is_active && holiday.date < getTehranToday() && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCancelPreview(holiday)}
                    className="min-h-11 w-fit! shrink-0 rounded-lg border border-rose-300 bg-rose-50 px-5 py-2 text-sm sm:min-h-9 font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/60"
                  >
                    <span className="flex items-center justify-center gap-2">
                      <CalendarX size={16} aria-hidden="true" />
                      لغو تعطیلی
                    </span>
                  </button>
                )}
              </div>
            </details>
  )
}
