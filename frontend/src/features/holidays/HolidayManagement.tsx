import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CalendarOff, RefreshCw } from 'lucide-react'

import { api } from '../../api/client'
import JalaliDatePicker from '../../components/ui/JalaliDatePicker'
import { getApiMessage } from '../../utils/errors'
import { dateToIso, addDays } from '../../utils/date'

type Holiday = {
  id: number
  date: string
  description: string
  created_by: {
    id: number
    username: string
    full_name: string
  } | null
}

type HolidayPreview = {
  date: string
  is_holiday: boolean
  reservation_count: number
  affected_users: number
  total_toman: number
}

const formatNumber = (value: number) => value.toLocaleString('fa-IR')

const formatHolidayDate = (value: string) =>
  new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'full',
    timeZone: 'Asia/Tehran',
  }).format(new Date(`${value}T12:00:00Z`))

export default function HolidayManagement() {
  const [date, setDate] = useState(dateToIso(addDays(new Date(), 1)))
  const [description, setDescription] = useState('')
  const [holidays, setHolidays] = useState<Holiday[]>([])
  const [preview, setPreview] = useState<HolidayPreview | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const requestId = useRef(0)
  const submittingRef = useRef(false)

  async function loadHolidays() {
    try {
      const rows = await api<Holiday[]>('/menus/holidays')
      setHolidays(rows)
    } catch (err) {
      setError(getApiMessage(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true

    api<Holiday[]>('/menus/holidays')
      .then((rows) => {
        if (active) setHolidays(rows)
      })
      .catch((err: unknown) => {
        if (active) setError(getApiMessage(err))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  async function handlePreview() {
    if (!description.trim() || busy || submittingRef.current) return

    const currentRequest = ++requestId.current
    const requestedDate = date

    setBusy(true)
    setPreview(null)
    setError('')
    setNotice('')

    try {
      const result = await api<HolidayPreview>(
        `/menus/holidays/preview?date=${encodeURIComponent(requestedDate)}`,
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
    if (!preview || preview.date !== date || busy || !description.trim() || submittingRef.current) return

    submittingRef.current = true
    requestId.current += 1
    setBusy(true)
    setError('')
    setNotice('')

    try {
      await api('/menus/holidays', {
        method: 'POST',
        body: JSON.stringify({
          date,
          description: description.trim(),
        }),
      })

      setPreview(null)
      setDescription('')
      setNotice('تعطیلی ثبت شد. رزروهای فعال این تاریخ لغو شدند.')
      await loadHolidays()
    } catch (err) {
      setPreview(null)
      setError(getApiMessage(err))
    } finally {
      submittingRef.current = false
      setBusy(false)
    }
  }

  function updateDate(value: string) {
    if (submittingRef.current) return
    requestId.current += 1
    setDate(value)
    setPreview(null)
    setBusy(false)
    setError('')
    setNotice('')
  }

  const exists = holidays.some((holiday) => holiday.date === date)

  return (
    <details className="min-w-0 rounded-xl border border-line bg-surface">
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
                setDescription(event.target.value)
                setPreview(null)
                setBusy(false)
              }}
              disabled={busy}
              placeholder="مثلاً تعطیلی سازمان به دلیل شرایط اضطراری"
            />
          </label>

          {exists && (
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
                بازیابی خودکار پس از حذف تعطیلی هنوز فعال نیست.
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
              onClick={() => void loadHolidays()}
              className="rounded-lg border border-line p-2 text-ink"
            >
              <RefreshCw size={17} />
            </button>
          </div>

          {loading && <p className="text-sm text-muted">در حال دریافت اطلاعات...</p>}

          {!loading && holidays.length === 0 && (
            <p className="text-sm text-muted">تعطیلی سازمانی ثبت نشده است.</p>
          )}

          {holidays.map((holiday) => (
            <div key={holiday.id} className="rounded-lg border border-line bg-raised p-3">
              <div className="font-semibold text-ink">
                {formatHolidayDate(holiday.date)}
              </div>
              <p className="mb-0 mt-1 text-sm text-muted">{holiday.description}</p>

              <div className="mt-3 border-t border-line pt-3 text-sm text-muted">
                {holiday.created_by ? (
                  <>
                    <p className="m-0">
                      ثبت‌کننده: {holiday.created_by.full_name}
                    </p>
                    <p className="mb-0 mt-1">
                      کد پرسنلی: {holiday.created_by.username}
                    </p>
                  </>
                ) : (
                  <p className="m-0">ثبت‌کننده نامشخص</p>
                )}
              </div>
            </div>
          ))}
        </section>
      </div>
    </details>
  )
}
