import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../app/queryKeys'
import type { FormEvent } from 'react'
import {
  useReportExport,
} from '../features/reports/useReportExport'
import { reportQueries } from '../features/reports/queries'
import type { ReportDateRange } from '../features/reports/types'
import EmptyState from '../components/ui/EmptyState'
import ErrorMessage from '../components/ui/ErrorMessage'
import JalaliDatePicker, { jalaliMonthStartISO } from '../components/ui/JalaliDatePicker'
import { buttonClass } from '../components/ui/buttonStyles'
import { dateToIso, formatDate } from '../utils/date'
import { getApiMessage } from '../utils/errors'
import { formatNumber as number } from '../utils/format'

export default function ReportPage() {
  const queryClient = useQueryClient()
  const today = dateToIso(new Date())
  const firstDay = jalaliMonthStartISO(today)

  const [fromDate, setFromDate] = useState(firstDay)
  const [toDate, setToDate] = useState(today)
  const [appliedRange, setAppliedRange] =
    useState<ReportDateRange>({
      from: firstDay,
      to: today,
    })

  const reportQuery = useQuery(
    reportQueries.buildings(
      appliedRange.from,
      appliedRange.to,
    ),
  )

  const buildings = reportQuery.data?.buildings ?? []
  const [selectedNumber, setSelectedNumber] = useState<string | null>(null)
  const [expandedDay, setExpandedDay] = useState<string | null>(null)
  const loading =
    reportQuery.isPending || reportQuery.isFetching
  const loaded = reportQuery.isSuccess
  const reportError = reportQuery.isError
    ? getApiMessage(reportQuery.error)
    : ''
  const {
    downloading,
    error,
    clearError,
    download,
  } = useReportExport()
  const [rangeError, setRangeError] = useState('')

  const totalReservations = buildings.reduce(
    (sum, building) => sum + building.reserved_count,
    0,
  )

  const validRange = Boolean(
    fromDate &&
    toDate &&
    fromDate <= toDate
  )

  const rangeMatches =
    fromDate === appliedRange.from &&
    toDate === appliedRange.to

  const canDownload =
    validRange &&
    rangeMatches &&
    loaded &&
    !loading &&
    !reportError &&
    !rangeError &&
    !downloading

  async function loadReport(event?: FormEvent) {
    event?.preventDefault()

    if (downloading) return

    clearError()
    setRangeError('')

    if (!fromDate || !toDate || fromDate > toDate) {
      setRangeError(
        'بازه تاریخ گزارش معتبر نیست.',
      )
      return
    }

    setSelectedNumber(null)
    setExpandedDay(null)

    if (
      fromDate === appliedRange.from &&
      toDate === appliedRange.to
    ) {
      await queryClient.cancelQueries({
        queryKey: queryKeys.reports.buildings(
          appliedRange.from,
          appliedRange.to,
        ),
        exact: true,
      })

      await reportQuery.refetch({
        cancelRefetch: true,
      })
      return
    }

    setAppliedRange({
      from: fromDate,
      to: toDate,
    })
  }

  async function downloadReport() {
    if (!canDownload) return

    await download(appliedRange)
  }

  return (
    <section className="min-w-0" aria-labelledby="report-title">
      <header className="mb-6">
        <p className="mb-2 text-xs font-bold text-accent">
          گزارش مدیریتی
        </p>
        <h1
          id="report-title"
          className="m-0 text-[clamp(26px,3vw,34px)] font-bold text-ink"
        >
          گزارش رزرو ساختمان‌ها
        </h1>
        <p className="mt-2 text-sm leading-7 text-muted">
          آمار رزرو هر ساختمان را در بازه دلخواه بررسی کن.
        </p>
      </header>

      <form
        className="flex flex-wrap items-end gap-3 rounded-[var(--radius)] border border-line bg-surface p-4 max-[680px]:flex-col max-[680px]:items-stretch"
        onSubmit={(event) => void loadReport(event)}
      >
        <fieldset className="min-w-[180px] border-0 p-0 max-[680px]:min-w-0">
          <legend className="mb-2 text-sm font-semibold text-ink">
            از تاریخ
          </legend>
          <JalaliDatePicker
            onChange={(value) => {
              setFromDate(value)
              setRangeError('')
              clearError()
            }}
            required
            value={fromDate}
          />
        </fieldset>

        <fieldset className="min-w-[180px] border-0 p-0 max-[680px]:min-w-0">
          <legend className="mb-2 text-sm font-semibold text-ink">
            تا تاریخ
          </legend>
          <JalaliDatePicker
            onChange={(value) => {
              setToDate(value)
              setRangeError('')
              clearError()
            }}
            required
            value={toDate}
          />
        </fieldset>

        <button
          className={buttonClass('primary', '')}
          disabled={loading || downloading || !validRange}
          type="submit"
        >
          {loading ? 'در حال دریافت…' : 'نمایش گزارش'}
        </button>

        <button
          className={buttonClass('neutral', '')}
          disabled={!canDownload}
          onClick={() => void downloadReport()}
          type="button"
        >
          {downloading ? 'در حال دریافت Excel…' : 'خروجی Excel'}
        </button>
      </form>

      {!validRange ? (
        <p role="alert" className="mt-3 text-sm text-negative">
          بازه تاریخ گزارش معتبر نیست.
        </p>
      ) : !rangeMatches && (
        <p role="status" className="mt-3 text-sm text-muted">
          بازه تاریخ تغییر کرده است. برای دریافت گزارش و خروجی Excel جدید،
          ابتدا نمایش گزارش را انتخاب کنید.
        </p>
      )}

      {(rangeError || reportError || error) && (
        <div className="mt-4">
          <ErrorMessage
            message={rangeError || reportError || error}
            onRetry={() => void loadReport()}
          />
        </div>
      )}

      {loading && (
        <p className="mt-5 text-sm text-muted" role="status">
          در حال بارگذاری گزارش ساختمان‌ها…
        </p>
      )}

      {loaded && validRange && !loading && !reportError && !rangeError && (
        <div className="mt-5">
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

          {buildings.length === 0 ? (
            <EmptyState
              title="رزروی برای ساختمان‌ها ثبت نشده"
              detail="در بازه انتخابی، رزرو فعال دارای شماره ساختمان وجود ندارد."
            />
          ) : (
            <div className="space-y-3">
              {buildings.map((building) => {
                const isExpanded = selectedNumber === building.building_number
                const detailsId = `building-details-${encodeURIComponent(building.building_number)}`

                return (
                  <article
                    key={building.building_number}
                    className="overflow-hidden rounded-xl border border-line bg-surface"
                  >
                    <h3 className="m-0">
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={detailsId}
                        onClick={() => {
                          setSelectedNumber(isExpanded ? null : building.building_number)
                          setExpandedDay(null)
                        }}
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
                            const open = expandedDay === dayKey
                            const dayDetailsId = `day-${encodeURIComponent(dayKey)}`

                            return (
                              <section key={dayKey} className="overflow-hidden rounded-lg border border-line bg-surface">
                                <h4 className="m-0">
                                  <button
                                    type="button"
                                    aria-expanded={open}
                                    aria-controls={dayDetailsId}
                                    onClick={() => setExpandedDay(open ? null : dayKey)}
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
                          })
                        )}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
