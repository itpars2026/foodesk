import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react'

import type { HolidayFilter } from '@/features/holidays/types'
import { formatNumber } from '@/features/holidays/formatting'

import type {
  useHolidayManagement,
} from '@/features/holidays/hooks/useHolidayManagement'

import HolidayRecordCard from './HolidayRecordCard'
import HolidayCancellationConfirmation from './HolidayCancellationConfirmation'

const HOLIDAY_FILTERS: { value: HolidayFilter; label: string }[] = [
  { value: 'all', label: 'همه' },
  { value: 'active', label: 'فعال' },
  { value: 'cancelled', label: 'لغوشده' },
]

type HolidayListProps = Pick<
  ReturnType<typeof useHolidayManagement>,
  | 'filter'
  | 'page'
  | 'loading'
  | 'listError'
  | 'holidays'
  | 'total'
  | 'totalPages'
  | 'busy'
  | 'cancelPreview'
  | 'setCancelPreview'
  | 'loadHolidays'
  | 'updateFilter'
  | 'updatePage'
  | 'handleCancelPreview'
  | 'handleConfirmCancellation'
>

export default function HolidayList(
  props: HolidayListProps,
) {
  const {
    filter,
    page,
    loading,
    listError,
    holidays,
    total,
    totalPages,
    busy,
    cancelPreview,
    setCancelPreview,
    loadHolidays,
    updateFilter,
    updatePage,
    handleCancelPreview,
    handleConfirmCancellation,
  } = props

  return (
<section className="grid gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="m-0 text-base font-semibold text-ink">تعطیلی‌های ثبت‌شده</h2>
            <button
              type="button"
              aria-label="تازه‌سازی تعطیلی‌ها"
              onClick={() => {
                setCancelPreview(null)
                void loadHolidays()
              }}
              disabled={busy}
              className="rounded-lg border border-line p-2 text-ink disabled:opacity-50"
            >
              <RefreshCw size={17} />
            </button>
          </div>

          <div
            role="group"
            aria-label="فیلتر وضعیت تعطیلی"
            className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-surface p-1"
          >
            {HOLIDAY_FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={filter === item.value}
                disabled={busy}
                onClick={() => updateFilter(item.value)}
                className={`min-h-11 rounded-md px-2 text-sm font-medium transition-colors disabled:opacity-50 ${
                  filter === item.value
                    ? 'bg-accent text-white'
                    : 'text-muted hover:bg-raised hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {loading && <p role="status" className="text-sm text-muted">در حال دریافت اطلاعات...</p>}

          {listError && (
            <p role="alert" className="text-sm text-red-600">
              {listError}
            </p>
          )}

          {!loading && !listError && holidays.length === 0 && (
            <p className="text-sm text-muted">
              {filter === 'active'
                ? 'تعطیلی فعالی وجود ندارد.'
                : filter === 'cancelled'
                  ? 'تعطیلی لغوشده‌ای وجود ندارد.'
                  : 'تعطیلی سازمانی ثبت نشده است.'}
            </p>
          )}

          {!loading && !listError && holidays.map((holiday) => (
            <HolidayRecordCard
              key={holiday.id}
              holiday={holiday}
              busy={busy}
              handleCancelPreview={handleCancelPreview}
            />
          ))}

          {!listError && total > 0 && (
            <nav
              aria-label="صفحه‌بندی تعطیلی‌ها"
              className="grid gap-2 rounded-lg border border-line bg-surface p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="صفحه قبل"
                  disabled={page === 1 || loading || busy}
                  onClick={() => updatePage(page - 1)}
                  className="flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 text-sm text-ink disabled:opacity-40"
                >
                  <ChevronRight size={17} />
                  قبلی
                </button>

                <span className="text-sm font-medium text-ink">
                  صفحه {formatNumber(page)} از {formatNumber(totalPages)}
                </span>

                <button
                  type="button"
                  aria-label="صفحه بعد"
                  disabled={page >= totalPages || loading || busy}
                  onClick={() => updatePage(page + 1)}
                  className="flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 text-sm text-ink disabled:opacity-40"
                >
                  بعدی
                  <ChevronLeft size={17} />
                </button>
              </div>

              <p className="m-0 text-center text-xs text-muted">
                مجموع {formatNumber(total)} تعطیلی
              </p>
            </nav>
          )}

          {cancelPreview && (
            <HolidayCancellationConfirmation
              cancelPreview={cancelPreview}
              busy={busy}
              handleConfirmCancellation={handleConfirmCancellation}
              setCancelPreview={setCancelPreview}
            />
          )}
        </section>
  )
}
