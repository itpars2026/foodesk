import { ChevronDown } from 'lucide-react'
import { formatNumber as number } from '@/utils/format'
import type { BuildingReport } from '@/features/reports/types'
import ReportDayDetails from './ReportDayDetails'

type ReportBuildingCardProps = {
  building: BuildingReport
  selectedNumber: string | null
  expandedDay: string | null
  toggleBuilding: (buildingNumber: string) => void
  toggleDay: (dayKey: string) => void
}

export default function ReportBuildingCard({
  building,
  selectedNumber,
  expandedDay,
  toggleBuilding,
  toggleDay,
}: ReportBuildingCardProps) {
  const isExpanded = selectedNumber === building.building_number
  const detailsId = `building-details-${encodeURIComponent(building.building_number)}`

  return (
<article
                    className="overflow-hidden rounded-xl border border-line bg-surface"
                  >
                    <h3 className="m-0">
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={detailsId}
                        onClick={() => toggleBuilding(building.building_number)}
                        className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 bg-accent-soft px-4 py-3 text-right text-accent transition-colors hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-accent dark:hover:brightness-110 sm:px-5"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <ChevronDown
                            aria-hidden="true"
                            size={17}
                            className={`shrink-0 transition-transform duration-200 motion-reduce:transition-none ${isExpanded ? '' : '-rotate-90'}`}
                          />
                          <span className="font-bold">ساختمان {building.building_number}</span>
                        </span>
                        <span className="shrink-0 text-xs font-medium sm:text-sm">
                          {number(building.reserved_count)} رزرو فعال
                        </span>
                      </button>
                    </h3>

                    {isExpanded && (
                      <div id={detailsId} className="space-y-3 bg-raised/50 p-3 sm:p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-sm">
                          <span className="text-muted">مجموع رزروهای فعال</span>
                          <strong className="font-bold text-ink">
                            {number(building.reserved_count)}
                          </strong>
                        </div>
                        {building.days.length === 0 ? (
                          <p className="px-2 py-3 text-sm text-muted">
                            برای این ساختمان جزئیات روزانه‌ای وجود ندارد.
                          </p>
                        ) : (
                          building.days.map((day, index) => {
                            const dayKey = `${building.building_number}:${day.date}:${day.food}:${index}`

                            return (
                              <ReportDayDetails
                                key={dayKey}
                                day={day}
                                dayKey={dayKey}
                                expandedDay={expandedDay}
                                toggleDay={toggleDay}
                              />
                            )
                          })
                        )}
                      </div>
                    )}
                  </article>
  )
}
