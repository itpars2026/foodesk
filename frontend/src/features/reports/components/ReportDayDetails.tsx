import { ChevronDown } from 'lucide-react'
import { formatDate } from '@/utils/date'
import { formatNumber as number } from '@/utils/format'
import type { BuildingReportDay } from '@/features/reports/types'

type ReportDayDetailsProps = {
  day: BuildingReportDay
  dayKey: string
  expandedDay: string | null
  toggleDay: (dayKey: string) => void
}

export default function ReportDayDetails({
  day,
  dayKey,
  expandedDay,
  toggleDay,
}: ReportDayDetailsProps) {
  const open = expandedDay === dayKey
  const dayDetailsId = `day-${encodeURIComponent(dayKey)}`

  return (
<section className="overflow-hidden rounded-lg border border-line bg-surface">
                                <h4 className="m-0">
                                  <button
                                    type="button"
                                    aria-expanded={open}
                                    aria-controls={dayDetailsId}
                                    onClick={() => toggleDay(dayKey)}
                                    className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-right transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-accent"
                                  >
                                    <span className="flex min-w-0 items-center gap-2">
                                      <ChevronDown
                                        aria-hidden="true"
                                        size={15}
                                        className={`shrink-0 text-accent transition-transform duration-200 motion-reduce:transition-none ${open ? '' : '-rotate-90'}`}
                                      />
                                      <span className="text-sm font-semibold text-ink">{formatDate(day.date)}</span>
                                    </span>
                                    <span className="min-w-0 truncate text-xs text-muted sm:text-sm">{day.food}</span>
                                  </button>
                                </h4>
                                {open && (
                                  <div id={dayDetailsId} className="grid gap-3 border-t border-line px-4 py-4 text-sm sm:grid-cols-2">
                                    <div className="flex items-center justify-between gap-2 rounded-lg bg-raised px-3 py-2">
                                      <span className="text-muted">رزرو فعال</span>
                                      <strong className="text-ink">{number(day.reserved_count)}</strong>
                                    </div>
                                    <div className="flex items-center justify-between gap-2 rounded-lg bg-raised px-3 py-2">
                                      <span className="text-muted">تعداد پرس غذا</span>
                                      <strong className="text-ink">{number(day.food_quantity)}</strong>
                                    </div>
                                  </div>
                                )}
                              </section>
  )
}
