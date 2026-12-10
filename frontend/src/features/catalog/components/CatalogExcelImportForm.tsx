import { useRef, useState } from 'react'

import { ApiError, apiClient } from '@/api/client'
import ErrorMessage from '@/components/ui/ErrorMessage'
import { useSessionMutationScope } from '@/app/sessionMutationScope'
import { useSessionLifecycle } from '@/hooks/useSessionLifecycle'
import { downloadBlob } from '@/utils/downloadBlob'
import { getApiMessage } from '@/utils/errors'

import { useCatalogMutations } from '../mutations'
import { useCatalogMutationLock } from '../hooks/useCatalogMutationLock'
import type {
  MonthlyWorkbookPreview,
  MonthlyWorkbookResult,
} from '../types'

const MAX_FILE_SIZE = 5 * 1024 * 1024


const buttonClass =
  'flex min-h-11 w-full items-center justify-center sm:mx-auto sm:min-h-9 sm:w-fit gap-2 rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-active disabled:cursor-not-allowed disabled:opacity-50'

const primaryButtonClass =
  'flex min-h-11 w-full items-center justify-center sm:mx-auto sm:min-h-9 sm:w-fit gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50'

type IconName =
  | 'upload'
  | 'file'
  | 'download'
  | 'check'
  | 'trash'
  | 'alert'

function WorkbookIcon({
  name,
  size = 20,
}: {
  name: IconName
  size?: number
}) {
  const paths: Record<IconName, string> = {
    upload: 'M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4',
    file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 12h8M8 16h8M12 12v8',
    download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
    check: 'M5 12l4 4L19 6',
    trash: 'M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
    alert: 'M12 8v5m0 4h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d={paths[name]} />
    </svg>
  )
}

function WorkbookSteps({ step }: { step: number }) {
  const labels = [
    'انتخاب فایل',
    'بررسی',
    'ثبت',
  ]

  return (
    <ol
      aria-label="مراحل ورود اکسل"
      className="flex min-w-0 items-start justify-between gap-1"
    >
      {labels.map((label, index) => (
        <li
          key={label}
          aria-current={step === index ? 'step' : undefined}
          className="relative flex min-w-0 flex-1 flex-col items-center gap-2"
        >
          {index < labels.length - 1 && (
            <span
              aria-hidden="true"
              className={`absolute start-[50%] top-3.5 h-px w-full ${
                step > index
                  ? 'bg-accent'
                  : 'bg-line'
              }`}
            />
          )}

          <span
            className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
              step >= index
                ? 'bg-accent text-white'
                : 'border border-line bg-surface text-ink'
            }`}
          >
            {step > index
              ? <WorkbookIcon name="check" size={16} />
              : (index + 1).toLocaleString('fa-IR')}
          </span>

          <span
            className={`text-center text-xs ${
              step === index
                ? 'font-bold text-accent'
                : 'text-ink opacity-70'
            }`}
          >
            {label}
          </span>
        </li>
      ))}
    </ol>
  )
}

type PriceConflict = {
  kind: 'foods' | 'sides' | 'drinks'
  product_id: number
  product_name: string
  sheet: string
  rows: number[]
  field: 'price' | 'container_price'
  existing_price: number
  uploaded_price: number
  difference: number
}

type ConflictResponse = {
  code: 'monthly_price_conflict'
  jalali_year: number
  jalali_month: number
  conflicts: PriceConflict[]
}

const monthNames = [
  'فروردین', 'اردیبهشت', 'خرداد',
  'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر',
  'دی', 'بهمن', 'اسفند',
]

const sheetNames: Record<string, string> = {
  Foods: 'غذاها',
  Sides: 'پیش‌غذاها',
  Drinks: 'نوشیدنی‌ها',
}

const formatNumber = (value: number) =>
  value.toLocaleString('fa-IR')

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isSafeNumber(value: unknown): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value)
}

function isPriceConflict(value: unknown): value is PriceConflict {
  if (!isRecord(value)) return false

  return (
    ['foods', 'sides', 'drinks'].includes(String(value.kind)) &&
    isSafeNumber(value.product_id) &&
    typeof value.product_name === 'string' &&
    typeof value.sheet === 'string' &&
    Array.isArray(value.rows) &&
    value.rows.every((row: unknown) =>
      isSafeNumber(row) && row >= 2
    ) &&
    ['price', 'container_price'].includes(String(value.field)) &&
    isSafeNumber(value.existing_price) &&
    isSafeNumber(value.uploaded_price) &&
    isSafeNumber(value.difference)
  )
}

function getPriceConflicts(
  error: string | ApiError,
): ConflictResponse | null {
  if (!(error instanceof ApiError)) return null

  const data = error.details

  if (
    !isRecord(data) ||
    data.code !== 'monthly_price_conflict' ||
    !isSafeNumber(data.jalali_year) ||
    !isSafeNumber(data.jalali_month) ||
    data.jalali_month < 1 ||
    data.jalali_month > 12 ||
    !Array.isArray(data.conflicts) ||
    !data.conflicts.length ||
    !data.conflicts.every(isPriceConflict)
  ) {
    return null
  }

  return {
    code: 'monthly_price_conflict',
    jalali_year: data.jalali_year,
    jalali_month: data.jalali_month,
    conflicts: data.conflicts,
  }
}

function priceFieldLabel(item: PriceConflict) {
  if (item.field === 'container_price') {
    return 'قیمت ظرف'
  }

  return item.kind === 'foods'
    ? 'قیمت غذا'
    : 'قیمت محصول'
}

function PriceConflictReport({
  data,
}: {
  data: ConflictResponse
}) {
  const groups = new Map<string, PriceConflict[]>()

  for (const conflict of data.conflicts) {
    const key = `${conflict.kind}:${conflict.product_id}`

    const group = groups.get(key) ?? []
    group.push(conflict)
    groups.set(key, group)
  }

  const products = [...groups.entries()]

  return (
    <section
      role="alert"
      className="grid min-w-0 gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-red-800 dark:border-line dark:bg-raised dark:text-ink sm:p-4"
    >
      <div className="flex items-start gap-2">
        <WorkbookIcon name="alert" size={22} />

        <div className="min-w-0">
          <h3 className="text-sm font-bold">
            {formatNumber(data.conflicts.length)}
            {' مغایرت قیمت شناسایی شد'}
          </h3>

          <p className="mt-1 text-xs leading-6">
            {monthNames[data.jalali_month - 1]}
            {' '}
            {formatNumber(data.jalali_year)}
            {' — '}
            {formatNumber(products.length)}
            {' محصول نیازمند اصلاح'}
          </p>
        </div>
      </div>

      {/* Desktop report */}
      <div className="hidden min-w-0 overflow-x-auto lg:block">
        <table className="w-full border-collapse text-right text-xs">
          <thead>
            <tr className="border-b border-red-200 dark:border-line">
              {[
                'محصول',
                'برگه و ردیف',
                'نوع قیمت',
                'قیمت ثبت‌شده',
                'قیمت اکسل',
                'اختلاف',
              ].map((label) => (
                <th
                  key={label}
                  scope="col"
                  className="px-2 py-3 font-bold"
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {data.conflicts.map((item) => (
              <tr
                key={`${item.kind}:${item.product_id}:${item.field}`}
                className="border-b border-red-200 dark:border-line"
              >
                <td className="px-2 py-3 font-bold">
                  {item.product_name}
                </td>

                <td className="px-2 py-3">
                  {sheetNames[item.sheet] ?? item.sheet}
                  {' — '}
                  {item.rows.map(formatNumber).join('، ')}
                </td>

                <td className="px-2 py-3">
                  {priceFieldLabel(item)}
                </td>

                <td className="whitespace-nowrap px-2 py-3 tabular-nums">
                  {formatNumber(item.existing_price)}
                </td>

                <td className="whitespace-nowrap px-2 py-3 tabular-nums">
                  {formatNumber(item.uploaded_price)}
                </td>

                <td
                  dir="ltr"
                  className="whitespace-nowrap px-2 py-3 text-right font-bold tabular-nums"
                >
                  {formatNumber(item.difference)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="mt-2 text-xs">
          تمام مبالغ به تومان هستند.
        </p>
      </div>

      {/* Mobile and tablet report */}
      <div className="grid min-w-0 gap-2 lg:hidden">
        {products.map(([key, conflicts], index) => {
          const item = conflicts[0]

          return (
            <details
              key={key}
              open={index === 0 ? true : undefined}
              className="min-w-0 rounded-lg border border-red-200 bg-surface dark:border-line"
            >
              <summary className="min-h-11 cursor-pointer p-3">
                <span className="text-sm font-bold">
                  {item.product_name}
                </span>

                <span className="mt-1 block text-xs leading-6">
                  {sheetNames[item.sheet] ?? item.sheet}
                  {' — ردیف '}
                  {item.rows.map(formatNumber).join('، ')}
                  {' — '}
                  {formatNumber(conflicts.length)}
                  {' مغایرت'}
                </span>
              </summary>

              <div className="grid gap-3 border-t border-line p-3">
                {conflicts.map((conflict) => (
                  <div
                    key={conflict.field}
                    className="grid gap-2 rounded-md bg-raised p-3 text-xs"
                  >
                    <p className="font-bold">
                      {priceFieldLabel(conflict)}
                    </p>

                    {[
                      ['قیمت ثبت‌شده', conflict.existing_price],
                      ['قیمت اکسل', conflict.uploaded_price],
                      ['اختلاف', conflict.difference],
                    ].map(([label, amount]) => (
                      <div
                        key={label}
                        className="flex flex-wrap items-center justify-between gap-2"
                      >
                        <span>{label}</span>

                        <span className="font-bold tabular-nums">
                          {formatNumber(Number(amount))}
                          {' تومان'}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </details>
          )
        })}
      </div>

      <p className="border-t border-red-200 pt-3 text-xs font-medium leading-6 dark:border-line">
        به دلیل وجود مغایرت، اطلاعات فایل ثبت نشد.
        قیمت‌های اکسل را اصلاح کنید و دوباره فایل را بررسی کنید.
      </p>
    </section>
  )
}

function WorkbookError({
  message: error,
}: {
  message: string | ApiError
}) {
  const conflicts = getPriceConflicts(error)

  if (conflicts) {
    return <PriceConflictReport data={conflicts} />
  }

  const message = typeof error === 'string'
    ? error
    : error.message

  if (message.includes('Conflicting monthly price:')) {
    return (
      <div
        role="alert"
        className="grid gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-red-800 dark:border-line dark:bg-raised dark:text-ink"
      >
        <div className="flex items-center gap-2">
          <WorkbookIcon name="alert" size={18} />
          <p className="text-sm font-bold">
            تداخل قیمت ماهانه
          </p>
        </div>

        <p className="text-xs leading-6">
          قیمت یکی از محصولات فایل با قیمت ثبت‌شده
          برای این ماه متفاوت است.
        </p>

        <p className="text-xs leading-6">
          برای تغییر قیمت از بخش فهرست و ویرایش
          تکی محصول استفاده کنید.
        </p>
      </div>
    )
  }

  const rows = [...message.matchAll(
    /(Foods|Sides|Drinks)!(\d+):\s*([\s\S]*?)(?=(?:Foods|Sides|Drinks)!\d+:|$)/g,
  )]

  if (!rows.length) {
    return (
      <div className="min-w-0 break-words">
        <ErrorMessage message={message} />
      </div>
    )
  }

  const sheets: Record<string, string> = {
    Foods: 'غذاها',
    Sides: 'پیش‌غذاها',
    Drinks: 'نوشیدنی‌ها',
  }

  function translate(detail: string) {
    const text = detail.trim().replace(/[,;.]$/, '')

    if (text.includes('already exists with different food')) {
      return 'برای این تاریخ و دسته، غذای دیگری ثبت شده است.'
    }

    if (text.includes('duplicate menu date')) {
      return 'تاریخ و دسته‌بندی منو تکراری است.'
    }

    if (text.includes('conflicting monthly price')) {
      return 'قیمت محصول در ردیف‌های فایل یکسان نیست.'
    }

    if (text.includes('unknown menu category')) {
      return 'دسته‌بندی غذا شناخته نشد.'
    }

    if (text.includes('inactive menu category')) {
      return 'دسته‌بندی غذا غیرفعال است.'
    }

    return text
  }

  return (
    <div
      role="alert"
      className="min-w-0 rounded-xl border border-red-200 bg-red-50 p-3 text-red-800 dark:border-line dark:bg-raised dark:text-ink"
    >
      <div className="flex items-center gap-2">
        <WorkbookIcon name="alert" />
        <p className="text-sm font-bold">
          فایل نیاز به اصلاح دارد
        </p>
      </div>

      <p className="mt-2 text-xs leading-6">
        {rows.length.toLocaleString('fa-IR')} خطای ردیفی شناسایی شد.
      </p>

      <div className="mt-3 grid max-h-60 gap-2 overflow-y-auto">
        {rows.map((row, index) => (
          <div
            key={index}
            className="min-w-0 rounded-lg border border-red-200 p-3 dark:border-line"
          >
            <p className="text-xs font-bold">
              {sheets[row[1]]} — ردیف{' '}
              {Number(row[2]).toLocaleString('fa-IR')}
            </p>

            <p
              dir="auto"
              className="mt-1 break-words text-xs leading-6"
            >
              {translate(row[3])}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}

function ImportSummary({
  result,
}: {
  result: MonthlyWorkbookResult
}) {
  const rows = [
    ['منوهای جدید', result.menus_created],
    ['غذاهای جدید', result.foods],
    ['پیش‌غذاهای جدید', result.sides],
    ['نوشیدنی‌های جدید', result.drinks],
  ] as const

  return (
    <div className="grid min-w-0 gap-2">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {rows.map(([label, count]) => (
          <div
            key={label}
            className="flex min-w-0 flex-col items-center gap-2 rounded-xl border border-line bg-raised px-2 py-4 text-center"
          >
            <dd className="text-xl font-bold tabular-nums text-accent">
              {count.toLocaleString('fa-IR')}
            </dd>

            <dt className="text-xs text-ink">
              {label}
            </dt>
          </div>
        ))}
      </dl>

      <p className="text-xs text-ink opacity-70">
        منوهای بدون تغییر:{' '}
        {result.menus_unchanged.toLocaleString('fa-IR')}
      </p>
    </div>
  )
}

export default function CatalogExcelImportForm() {
  const mutations = useCatalogMutations()
  const mutationLock = useCatalogMutationLock()
  const scope = useSessionMutationScope()
  const { canUpdateUI } = useSessionLifecycle()

  const inputRef = useRef<HTMLInputElement>(null)

  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] =
    useState<MonthlyWorkbookPreview | null>(null)
  const [result, setResult] =
    useState<MonthlyWorkbookResult | null>(null)
  const [error, setError] = useState<string | ApiError>('')
  const [downloading, setDownloading] = useState(false)

  const busy = mutationLock.busy || downloading

  function selectFile(selected: File | null) {
    setFile(null)
    setPreview(null)
    setResult(null)
    setError('')

    if (!selected) return

    if (!selected.name.toLowerCase().endsWith('.xlsx')) {
      setError('فقط فایل با پسوند xlsx مجاز است.')
      if (inputRef.current) inputRef.current.value = ''
      return
    }

    if (!selected.size || selected.size > MAX_FILE_SIZE) {
      setError('فایل باید غیرخالی و حداکثر پنج مگابایت باشد.')
      if (inputRef.current) inputRef.current.value = ''
      return
    }

    setFile(selected)
  }

  function clearFile() {
    selectFile(null)

    if (inputRef.current) {
      inputRef.current.value = ''
    }
  }

  async function downloadTemplate() {
    if (!canUpdateUI() || downloading) return
    if (!mutationLock.acquire()) return

    setDownloading(true)
    setError('')

    try {
      const blob = await scope.run(async (signal) => {
        const response = await apiClient.get<Blob>(
          '/monthly-pricing/template',
          {
            responseType: 'blob',
            signal,
          },
        )

        signal.throwIfAborted()

        return response.data
      })

      if (!canUpdateUI()) return

      downloadBlob(blob, () => 'sample_monthly_menu.xlsx')
    } catch (downloadError) {
      if (canUpdateUI()) {
        setError(getApiMessage(downloadError))
      }
    } finally {
      if (canUpdateUI()) setDownloading(false)
      mutationLock.release()
    }
  }

  async function previewWorkbook() {
    if (!file || !canUpdateUI()) return
    if (!mutationLock.acquire()) return

    setError('')
    setResult(null)
    setPreview(null)

    try {
      const response =
        await mutations.importPreview.mutateAsync(file)

      if (!canUpdateUI()) return

      if (
        response.dry_run !== true ||
        !response.preview_token ||
        !/^[a-f0-9]{64}$/.test(response.sha256)
      ) {
        throw new Error('پاسخ پیش‌بررسی فایل نامعتبر است.')
      }

      setPreview(response)
    } catch (previewError) {
      if (canUpdateUI()) {
        setError(
          previewError instanceof ApiError
            ? previewError
            : getApiMessage(previewError),
        )
      }
    } finally {
      mutationLock.release()
    }
  }

  async function importWorkbook() {
    if (!file || !preview || !canUpdateUI()) return
    if (!mutationLock.acquire()) return

    setError('')

    try {
      const response =
        await mutations.importWorkbook.mutateAsync({
          file,
          sha256: preview.sha256,
          preview_token: preview.preview_token,
        })

      if (!canUpdateUI()) return

      clearFile()
      setResult(response)
    } catch (importError) {
      if (canUpdateUI()) {
        setPreview(null)
        setError(
          importError instanceof ApiError
            ? importError
            : getApiMessage(importError),
        )
      }
    } finally {
      mutationLock.release()
    }
  }

  return (

    <div className="w-full min-w-0">
      <div className="grid min-w-0 gap-3 rounded-lg bg-surface p-3 sm:p-4">

        <WorkbookSteps
          step={result ? 3 : preview ? 2 : file ? 1 : 0}
        />

        <div className="border-t border-line" />

        <input
          ref={inputRef}
          id="monthly-menu-workbook"
          type="file"
          accept=".xlsx"
          disabled={busy}
          aria-label="انتخاب فایل اکسل"
          className="sr-only"
          onChange={(event) =>
            selectFile(event.target.files?.[0] ?? null)
          }
        />

        {result ? (
          <div className="grid gap-4">
            <div
              role="status"
              className="flex flex-col items-center gap-3 py-5 text-center"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent-soft text-accent">
                <WorkbookIcon name="check" size={34} />
              </span>

              <h3 className="text-base font-bold text-ink">
                اطلاعات با موفقیت ثبت شد
              </h3>

              <p className="text-xs leading-6 text-ink opacity-70">
                می‌توانید اطلاعات ثبت‌شده را در فهرست مشاهده کنید.
              </p>
            </div>

            <ImportSummary result={result} />

            <button
              type="button"
              disabled={busy}
              className={buttonClass}
              onClick={clearFile}
            >
              ورود فایل جدید
            </button>
          </div>
        ) : !file ? (
          <div className="grid min-w-0 gap-3">
            <label
              htmlFor="monthly-menu-workbook"
              className={`flex min-w-0 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-line bg-raised px-3 py-4 sm:py-5 text-center transition-colors ${
                busy
                  ? 'cursor-not-allowed opacity-50'
                  : 'cursor-pointer hover:border-accent'
              }`}
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <WorkbookIcon name="upload" size={28} />
              </span>

              <span className="text-sm font-bold text-ink">
                انتخاب فایل اکسل
              </span>

              <span className="text-xs leading-6 text-ink opacity-70">
                فرمت XLSX، حداکثر پنج مگابایت
              </span>
            </label>

            <button
              type="button"
              disabled={busy}
              onClick={() => void downloadTemplate()}
              className="flex min-h-11 items-center justify-center gap-2 text-sm font-medium text-accent hover:underline disabled:opacity-50"
            >
              <WorkbookIcon name="download" size={18} />

              {downloading
                ? 'در حال دانلود...'
                : 'دریافت فایل نمونه'}
            </button>
          </div>
        ) : (
          <div className="grid min-w-0 gap-4">

            <div className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-raised p-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <WorkbookIcon name="file" size={22} />
              </span>

              <div className="min-w-0 flex-1">
                <p
                  dir="ltr"
                  className="break-all text-right text-xs font-bold text-ink"
                >
                  {file.name}
                </p>

                <p className="mt-1 text-xs text-ink opacity-70">
                  {(file.size / 1024).toLocaleString(
                    'fa-IR',
                    { maximumFractionDigits: 1 },
                  )} کیلوبایت
                </p>
              </div>

              <button
                type="button"
                aria-label="حذف فایل"
                title="حذف فایل"
                disabled={busy}
                onClick={clearFile}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink hover:bg-active disabled:opacity-50"
              >
                <WorkbookIcon name="trash" />
              </button>
            </div>

            {error && <WorkbookError message={error} />}

            {preview ? (
              <div className="grid min-w-0 gap-4">

                <div
                  role="status"
                  className="flex items-center gap-2 text-sm font-bold text-accent"
                >
                  <WorkbookIcon name="check" />
                  فایل معتبر است
                </div>

                <ImportSummary result={preview} />

                <p className="text-xs leading-6 text-ink opacity-70">
                  هنوز اطلاعاتی ثبت نشده است.
                  پس از تأیید، داده‌ها ثبت می‌شوند.
                  قیمت‌ها به‌صورت خودکار قفل نخواهند شد.
                </p>

                <button
                  type="button"
                  disabled={busy}
                  className={primaryButtonClass}
                  onClick={() => void importWorkbook()}
                >
                  {mutations.importWorkbook.isPending
                    ? 'در حال ثبت...'
                    : 'تأیید و ثبت اطلاعات'}
                </button>

                <button
                  type="button"
                  disabled={busy}
                  className={buttonClass}
                  onClick={clearFile}
                >
                  انصراف
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                className={primaryButtonClass}
                onClick={() => void previewWorkbook()}
              >
                {mutations.importPreview.isPending
                  ? 'در حال بررسی...'
                  : 'بررسی فایل'}
              </button>
            )}
          </div>
        )}

        {!file && error && (
          <WorkbookError message={error} />
        )}

      </div>
    </div>
  )
}
