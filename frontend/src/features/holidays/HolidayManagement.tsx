import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '../../app/queryKeys'
import { holidayQueries } from './queries'
import type {
  Holiday,
  HolidayFilter,
  HolidayPreview,
  HolidayCancelPreview,
} from './types'
import { AlertTriangle, CalendarOff, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'

import { ApiError } from '../../api/client'
import { useHolidayMutations } from './mutations'
import { useSessionMutationScope } from '../../app/sessionMutationScope'
import JalaliDatePicker from '../../components/ui/JalaliDatePicker'
import { getApiMessage } from '../../utils/errors'

const PAGE_SIZE = 5

const HOLIDAY_FILTERS: { value: HolidayFilter; label: string }[] = [
  { value: 'all', label: 'همه' },
  { value: 'active', label: 'فعال' },
  { value: 'cancelled', label: 'لغوشده' },
]

const formatNumber = (value: number) => value.toLocaleString('fa-IR')

const formatHolidayDate = (value: string) =>
  new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'full',
    timeZone: 'Asia/Tehran',
  }).format(new Date(`${value}T12:00:00Z`))

const getTehranToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

export default function HolidayManagement() {
  const [date, setDate] = useState(getTehranToday)
  const [description, setDescription] = useState('')
  const queryClient = useQueryClient()
  const mutations = useHolidayMutations()
  const mutationScope = useSessionMutationScope()
  const mounted = useRef(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [filter, setFilter] = useState<HolidayFilter>('all')
  const [page, setPage] = useState(1)
  const listOptions = holidayQueries.list(filter, page)

  const listQuery = useQuery({
    ...listOptions,
    enabled: panelOpen,
  })

  const listRequestError = listQuery.error

  const invalidPage =
    page > 1 &&
    listRequestError instanceof ApiError &&
    listRequestError.status === 404 &&
    listRequestError.details !== null &&
    typeof listRequestError.details === 'object' &&
    'code' in listRequestError.details &&
    listRequestError.details.code === 'invalid_page'

  const loading =
    listQuery.isPending ||
    listQuery.isFetching ||
    invalidPage

  const listError =
    !loading && listRequestError
      ? getApiMessage(listRequestError)
      : ''

  const holidays = listQuery.data?.results ?? []
  const total = listQuery.data?.count ?? 0

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const [preview, setPreview] = useState<HolidayPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const requestId = useRef(0)
  const submittingRef = useRef(false)
  const [cancelPreview, setCancelPreview] = useState<HolidayCancelPreview | null>(null)

  if (invalidPage && !listQuery.isFetching) {
    setCancelPreview(null)
    setPage(1)
  }

  function checkMutationRefresh() {
    const state = queryClient.getQueryState(
      listOptions.queryKey,
    )

    const err = state?.error

    const recoverablePage =
      page > 1 &&
      err instanceof ApiError &&
      err.status === 404 &&
      err.details !== null &&
      typeof err.details === 'object' &&
      'code' in err.details &&
      err.details.code === 'invalid_page'

    if (err && !recoverablePage) {
      setError(
        'عملیات با موفقیت انجام شد، اما تازه‌سازی فهرست تعطیلی‌ها ناموفق بود. لطفاً فهرست را تازه‌سازی کنید.',
      )
    }
  }

  async function loadHolidays() {
    try {
      await queryClient.cancelQueries({
        queryKey: listOptions.queryKey,
        exact: true,
      })

      await queryClient.fetchQuery(listOptions)

      return true
    } catch {
      return false
    }
  }

  function updateFilter(value: HolidayFilter) {
    if (busy || value === filter) return

    setCancelPreview(null)
    setFilter(value)
    setPage(1)
  }

  function updatePage(value: number) {
    if (busy || loading || value < 1 || value > totalPages || value === page) return

    setCancelPreview(null)
    setPage(value)
  }

  function cancelPendingPreviews() {
    void queryClient.cancelQueries({
      queryKey: queryKeys.holidays.previews,
    })

    void queryClient.cancelQueries({
      queryKey: queryKeys.holidays.cancelPreviews,
    })
  }

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
      requestId.current += 1

      void queryClient.cancelQueries({
        queryKey: queryKeys.holidays.previews,
      })

      void queryClient.cancelQueries({
        queryKey: queryKeys.holidays.cancelPreviews,
      })
    }
  }, [queryClient])

  async function handlePreview() {
    if (!description.trim() || busy || submittingRef.current) return

    const currentRequest = ++requestId.current
    const requestedDate = date

    setBusy(true)
    setPreview(null)
    setError('')
    setNotice('')

    try {
      const result = await queryClient.fetchQuery(
        holidayQueries.preview(requestedDate),
      )
      if (currentRequest === requestId.current) {
        setPreview(result)
      }
    } catch (err) {
      if (currentRequest === requestId.current) {
        setError(getApiMessage(err))
      }
    } finally {
      if (currentRequest === requestId.current) {
        setBusy(false)
      }
    }
  }

  async function handleConfirm() {
    if (!mutationScope.isActive() || !preview || preview.is_holiday || preview.date !== date || busy || !description.trim() || submittingRef.current) return

    submittingRef.current = true
    requestId.current += 1
    setBusy(true)
    setError('')
    setNotice('')

    try {
      await mutations.create.mutateAsync({
        date,
        description: description.trim(),
      })

      if (!mounted.current || !mutationScope.isActive()) return

      setPreview(null)
      setDescription('')
      setNotice('تعطیلی ثبت شد. رزروهای فعال این تاریخ لغو شدند.')
      checkMutationRefresh()
    } catch (err) {
      if (mounted.current && mutationScope.isActive()) {
        setPreview(null)
        setError(getApiMessage(err))
      }
    } finally {
      submittingRef.current = false

      if (mounted.current && mutationScope.isActive()) {
        setBusy(false)
      }
    }
  }

  function updateDate(value: string) {
    if (submittingRef.current) return
    requestId.current += 1
    cancelPendingPreviews()
    setDate(value)
    setPreview(null)
    setBusy(false)
    setError('')
    setNotice('')
  }

  const exists =
    !loading &&
    !listError &&
    holidays.some((holiday) => holiday.date === date && holiday.is_active)

  async function handleCancelPreview(holiday: Holiday) {
    if (busy || submittingRef.current || !holiday.is_active ||
        holiday.date >= getTehranToday()) return

    const currentRequest = ++requestId.current
    setBusy(true)
    setCancelPreview(null)
    setPreview(null)
    setError('')
    setNotice('')

    try {
      const result = await queryClient.fetchQuery(
        holidayQueries.cancelPreview(holiday.id),
      )
      if (currentRequest === requestId.current) {
        setCancelPreview(result)
      }
    } catch (err) {
      if (currentRequest === requestId.current) setError(getApiMessage(err))
    } finally {
      if (currentRequest === requestId.current) setBusy(false)
    }
  }

  async function handleConfirmCancellation() {
    if (!mutationScope.isActive() || !cancelPreview || busy || submittingRef.current) return

    const holiday = holidays.find((item) => item.id === cancelPreview.id)
    if (loading || listError || !holiday?.is_active || holiday.date >= getTehranToday()) {
      setCancelPreview(null)
      return
    }

    submittingRef.current = true
    ++requestId.current
    setBusy(true)
    setError('')
    setNotice('')

    try {
      const result = await mutations.cancel.mutateAsync(
        holiday.id,
      )

      if (!mounted.current || !mutationScope.isActive()) return
      setCancelPreview(null)
      setNotice(
        `تعطیلی لغو شد و ${formatNumber(result.restored_count)} رزرو بازیابی شد.`,
      )
      checkMutationRefresh()
    } catch (err) {
      if (mounted.current && mutationScope.isActive()) {
        setCancelPreview(null)
        setError(getApiMessage(err))
      }
    } finally {
      submittingRef.current = false

      if (mounted.current && mutationScope.isActive()) {
        setBusy(false)
      }
    }
  }

  return (
    <details
      className="min-w-0 rounded-xl border border-line bg-surface"
      onToggle={(event) => {
        if (event.target === event.currentTarget) {
          setPanelOpen(event.currentTarget.open)
        }
      }}
    >
      <summary className="cursor-pointer bg-accent-soft px-5 py-5 text-base font-bold text-accent dark:bg-active">
        مدیریت تعطیلی‌های سازمانی
      </summary>

      <div className="grid gap-4 p-4">
        <section className="grid gap-3 rounded-xl border border-line bg-raised p-4">
          <h2 className="m-0 flex items-center gap-2 text-base font-semibold text-ink">
            <CalendarOff size={20} />
            ثبت تعطیلی جدید
          </h2>

          <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
            <legend className="mb-2 text-sm font-medium text-ink">
              تاریخ تعطیلی
            </legend>
            <JalaliDatePicker
              value={date}
              onChange={updateDate}
              required
            />
          </fieldset>

          <label className="grid gap-2 text-sm font-medium text-ink">
            دلیل تعطیلی
            <textarea
              className="min-h-24 w-full rounded-lg border border-line bg-surface p-3 text-ink"
              maxLength={255}
              value={description}
              onChange={(event) => {
                if (submittingRef.current) return
                requestId.current += 1
                cancelPendingPreviews()
                setDescription(event.target.value)
                setPreview(null)
                setBusy(false)
              }}
              disabled={busy}
              placeholder="مثلاً تعطیلی سازمان به دلیل شرایط اضطراری"
            />
          </label>

          {(exists || preview?.is_holiday) && (
            <p className="m-0 text-sm text-amber-700 dark:text-amber-300">
              این تاریخ قبلاً تعطیل اعلام شده است.
            </p>
          )}

          <button
            type="button"
            onClick={() => void handlePreview()}
            disabled={busy || exists || !date || !description.trim()}
            className="min-h-11 rounded-lg bg-accent px-4 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? 'در حال بررسی...' : 'بررسی رزروهای تحت تأثیر'}
          </button>

          {preview && (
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
          )}

          {error && <p role="alert" className="m-0 text-sm text-red-600">{error}</p>}
          {notice && <p role="status" className="m-0 text-sm text-green-700 dark:text-green-300">{notice}</p>}
        </section>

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
            <details
              key={holiday.id}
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

              <div className="grid gap-3 border-t border-line bg-surface p-4">
                <h3 className="m-0 text-sm font-semibold text-ink">
                  جزئیات تعطیلی
                </h3>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-line bg-raised p-3">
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
                    <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3 dark:border-rose-900/60 dark:bg-rose-950/20">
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
                    className="min-h-11 rounded-lg border border-rose-300 bg-rose-50 px-4 font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/60"
                  >
                    لغو تعطیلی
                  </button>
                )}
              </div>
            </details>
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
          )}
        </section>
      </div>
    </details>
  )
}
