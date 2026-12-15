import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Download, FileSpreadsheet, Upload, Trash2, LoaderCircle, AlertCircle } from 'lucide-react'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/app/queryKeys'
import { useSessionLifecycle } from '@/hooks/useSessionLifecycle'
import type { useProfileSubmissionGuard } from '@/features/profile/hooks/useProfileSubmissionGuard'
import { downloadBlob } from '@/utils/downloadBlob'
import { getApiMessage } from '@/utils/errors'
import { downloadEmployeeImportTemplate, isActiveEmployeeImport, submitEmployeeImport } from '../api'
import type { EmployeeImportJob, EmployeeImportPage, EmployeeImportStatus } from '../api'
import { useEmployeeImportPage } from '../hooks/useEmployeeImports'
import type { useEmployeeImports } from '../hooks/useEmployeeImports'

const MAX_FILE_SIZE = 5 * 1024 * 1024
const buttonClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink disabled:opacity-50'
const statusLabels: Record<EmployeeImportStatus, string> = {
  pending: 'در صف پردازش',
  processing: 'در حال پردازش',
  completed: 'پردازش موفق',
  failed: 'پردازش ناموفق',
}
const reasons: Record<string, string> = {
  'Protected account or insufficient permissions.': 'حساب محافظت‌شده است یا مجوز کافی ندارید.',
  'national_id is required for new employees': 'کد ملی برای کارمند جدید الزامی است.',
  'Existing employee has no profile': 'کارمند موجود فاقد پروفایل است.',
  'Building is inactive.': 'ساختمان غیرفعال است.',
  'Department is inactive.': 'دپارتمان غیرفعال است.',
  'national_id must be stored as Excel text': 'کد ملی باید با قالب Text وارد شود.',
  'formulas are not allowed': 'استفاده از فرمول مجاز نیست.',
  'use TRUE or FALSE': 'وضعیت فعالیت باید TRUE یا FALSE باشد.',
  'value is required': 'مقدار الزامی است.',
  'Duplicate personnel number.': 'کد پرسنلی تکراری است.',
  'Invalid row data.': 'اطلاعات ردیف نامعتبر است.',
  'Workbook exceeds the size limit.': 'حجم فایل بیش از حد مجاز است.',
  'Workbook exceeds the archive limit.': 'ساختار فشرده فایل بیش از حد مجاز است.',
  'Workbook exceeds the allowed dimensions.': 'تعداد ردیف‌ها یا ستون‌ها بیش از حد مجاز است.',
  'Invalid workbook archive.': 'ساختار فایل اکسل نامعتبر است.',
  'Employee import is not authorized.': 'مجوز ورود کارکنان وجود ندارد.',
  'Missing required sheet: Employees': 'برگه Employees در فایل وجود ندارد.',
  'Employees: no data rows found': 'فایل فاقد اطلاعات کارکنان است.',
  'Workbook validation or authorization failed.': 'اعتبارسنجی فایل یا مجوز ناموفق بود.',
  'Workbook validation failed.': 'اعتبارسنجی فایل ناموفق بود.',
  'Employee import failed. Submit a new workbook.': 'پردازش ناموفق بود. فایل را دوباره ارسال کنید.',
  'Employee import expired. Submit a new workbook.': 'مهلت پردازش پایان یافته است. فایل را دوباره ارسال کنید.',
}
function translateError(message: string) {
  const row = /^Employees!(\d+): (.*)$/.exec(message)
  if (row) return `ردیف ${Number(row[1]).toLocaleString('fa-IR')}: ${reasons[row[2]] ?? 'اطلاعات نامعتبر است.'}`
  return reasons[message] ?? 'پردازش فایل ناموفق بود.'
}

function EmployeeImportSteps({ step }: { step: number }) {
  const labels = [
    'انتخاب فایل',
    'پردازش',
    'نتیجه',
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
                ? 'bg-accent text-[var(--accent-contrast)]'
                : 'border border-line bg-surface text-ink'
            }`}
          >
            {step > index
              ? <Check aria-hidden="true" size={16} />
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

function JobResult({ job }: { job: EmployeeImportJob }) {
  return (
    <li className="min-w-0 rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className={job.status === 'completed' ? 'font-bold text-positive' : job.status === 'failed' ? 'font-bold text-negative' : 'font-bold text-ink'}>{statusLabels[job.status]}</span>
        <time dateTime={job.created_at} className="text-xs text-muted">{new Date(job.created_at).toLocaleString('fa-IR')}</time>
      </div>
      {job.status === 'completed' && <p className="mt-2 text-sm text-positive">{job.processed_rows.toLocaleString('fa-IR')} ردیف با موفقیت پردازش شد.</p>}
      {isActiveEmployeeImport(job) && <p role="status" className="mt-2 text-sm text-muted">{job.total_rows > 0 ? `${job.total_rows.toLocaleString('fa-IR')} ردیف معتبر؛ ثبت نهایی هنوز تکمیل نشده است.` : 'منتظر تکمیل بررسی و پردازش فایل…'}</p>}
      {job.status === 'failed' && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-negative">جزئیات خطا ({job.errors.length.toLocaleString('fa-IR')})</summary>
          <p className="mt-2 text-xs text-muted">هیچ ردیفی از این فایل ثبت نشده است.</p>
          <ul className="mt-2 max-h-60 list-disc overflow-y-auto ps-5 text-negative">
            {job.errors.map((error, index) => <li key={`${index}:${error}`} className="break-words py-1">{translateError(error)}</li>)}
          </ul>
        </details>
      )}
    </li>
  )
}

export default function EmployeeExcelImportForm({ userId, query, guard }: {
  userId: number
  query: ReturnType<typeof useEmployeeImports>
  guard: ReturnType<typeof useProfileSubmissionGuard>
}) {
  const client = useQueryClient()
  const { scope, canUpdateUI } = useSessionLifecycle()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState<'upload' | 'download' | null>(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [dismissedJobId, setDismissedJobId] = useState<string>()
  const historyQuery = useEmployeeImportPage(userId, page === 1 ? 2 : page, page > 1)
  const displayed = page === 1 ? query : historyQuery
  const activeJob = query.data?.results.find(isActiveEmployeeImport)
  const canSubmit = query.isSuccess && !query.isError && !query.isFetching && !activeJob && scope.isActive()

  const latestJob = query.data?.results[0]
  const currentJob = activeJob ?? (!file && latestJob?.id !== dismissedJobId ? latestJob : undefined)
  const step = activeJob || busy === 'upload' ? 1 : currentJob ? 2 : 0
  const fileDisabled = busy !== null || !canSubmit

  function selectFile(selected: File | null) {
    if (fileDisabled || !canUpdateUI()) return
    setFile(null)
    setError('')
    if (!selected) return
    if (!selected.name.toLowerCase().endsWith('.xlsx') || !selected.size || selected.size > MAX_FILE_SIZE) {
      setError('فایل باید غیرخالی، با پسوند xlsx و حداکثر پنج مگابایت باشد.')
      if (inputRef.current) inputRef.current.value = ''
      return
    }
    setDismissedJobId(latestJob?.id)
    setFile(selected)
  }

  async function downloadTemplate() {
    if (!canUpdateUI() || busy) return
    const release = guard.beginSubmission()
    if (!release) return
    setBusy('download')
    setError('')
    try {
      const blob = await scope.run(downloadEmployeeImportTemplate)
      if (canUpdateUI()) downloadBlob(blob, () => 'employees-template.xlsx')
    } catch (cause) {
      if (canUpdateUI()) setError(getApiMessage(cause))
    } finally {
      release()
      if (canUpdateUI()) setBusy(null)
    }
  }

  async function upload() {
    if (!file || busy || !canSubmit || !canUpdateUI()) return
    const release = guard.beginSubmission()
    if (!release) return
    setBusy('upload')
    setError('')
    const filters = { queryKey: queryKeys.employees.importsRoot(userId) }
    try {
      await client.cancelQueries(filters)
      if (!scope.isActive()) return
      const job = await scope.run(signal => submitEmployeeImport(file, signal))
      if (!scope.isActive()) return
      // Store only job metadata, never the workbook in the query/mutation cache.
      client.setQueryData<EmployeeImportPage>(queryKeys.employees.imports(userId, 1), previous => {
        if (!previous) return { count: 1, next: null, previous: null, results: [job] }
        if (previous.results.some(item => item.id === job.id)) return previous
        return { ...previous, count: previous.count + 1, results: [job, ...previous.results].slice(0, 20) }
      })
      if (canUpdateUI()) {
        setFile(null)
        setDismissedJobId(undefined)
        setPage(1)
        if (inputRef.current) inputRef.current.value = ''
      }
    } catch (cause) {
      if (canUpdateUI()) setError(cause instanceof ApiError && cause.status === 409
        ? 'یک فایل دیگر در حال پردازش است. ابتدا منتظر پایان آن بمانید.'
        : getApiMessage(cause))
    } finally {
      // A transport error may occur after the server accepted the request.
      try {
        if (scope.isActive()) await client.invalidateQueries(filters)
      } finally {
        release()
        if (canUpdateUI()) setBusy(null)
      }
    }
  }

  return (
    <section aria-label="ورود گروهی کارکنان" className="grid min-w-0 gap-3">
      <div className="grid min-w-0 gap-3 rounded-lg bg-surface p-3 sm:p-4">
        <EmployeeImportSteps step={step} />
        <div className="border-t border-line" />
        <input id="employee-import-workbook" ref={inputRef} type="file" accept=".xlsx"
          aria-label="انتخاب فایل اکسل" disabled={fileDisabled} className="peer sr-only"
          onChange={event => selectFile(event.target.files?.[0] ?? null)} />
        {currentJob ? (
          <div className="grid min-w-0 gap-3">
            <div className="flex justify-center pt-3">
              <span className={`flex h-16 w-16 items-center justify-center rounded-full ${currentJob.status === 'failed' ? 'bg-raised text-negative' : 'bg-accent-soft text-accent'}`}>
                {isActiveEmployeeImport(currentJob) ? <LoaderCircle aria-hidden="true" size={32} className="animate-spin motion-reduce:animate-none" /> : currentJob.status === 'completed' ? <Check aria-hidden="true" size={34} /> : <AlertCircle aria-hidden="true" size={34} />}
              </span>
            </div>
            <ul className="grid list-none p-0"><JobResult job={currentJob} /></ul>
            {!activeJob && <button type="button" className={`${buttonClass} sm:mx-auto sm:w-fit`} disabled={fileDisabled} onClick={() => { setDismissedJobId(currentJob.id); setError('') }}>ورود فایل جدید</button>}
          </div>
        ) : !file ? (
          <label htmlFor="employee-import-workbook"
            onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = fileDisabled ? 'none' : 'copy' }}
            onDrop={event => { event.preventDefault(); if (!fileDisabled) selectFile(event.dataTransfer.files[0] ?? null) }}
            className={`flex min-w-0 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-line bg-raised px-3 py-4 text-center peer-focus-visible:outline-2 peer-focus-visible:outline-accent transition-colors sm:py-5 ${fileDisabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-accent'}`}>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent"><Upload aria-hidden="true" size={28} /></span>
            <span className="text-sm font-bold text-ink">انتخاب فایل اکسل</span>
            <span className="text-xs leading-6 text-muted">فرمت XLSX، حداکثر پنج مگابایت و ۲۰۰۰ کارمند</span>
          </label>
        ) : (
          <div className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-raised p-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"><FileSpreadsheet aria-hidden="true" size={22} /></span>
            <div className="min-w-0 flex-1">
              <p dir="ltr" className="break-all text-right text-xs font-bold text-ink">{file.name}</p>
              <p className="mt-1 text-xs text-muted">{(file.size / 1024).toLocaleString('fa-IR', { maximumFractionDigits: 1 })} کیلوبایت</p>
            </div>
            <button type="button" aria-label="حذف فایل" disabled={busy !== null} onClick={() => { setFile(null); setError(''); if (inputRef.current) inputRef.current.value = '' }} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink hover:bg-active disabled:opacity-50"><Trash2 aria-hidden="true" size={20} /></button>
          </div>
        )}
        {!currentJob && <>
          <button type="button" className="flex min-h-11 items-center justify-center gap-2 text-sm font-medium text-accent hover:underline disabled:opacity-50" disabled={busy !== null} onClick={() => void downloadTemplate()}><Download aria-hidden="true" size={18} />{busy === 'download' ? 'در حال دانلود…' : 'دریافت فایل نمونه'}</button>
          <p className="text-xs leading-6 text-muted">اطلاعات کارکنان موجود ممکن است به‌روزرسانی شود؛ رمز عبور آن‌ها تغییر نمی‌کند. ثبت تمام ردیف‌ها پس از اعتبارسنجی انجام می‌شود.</p>
          <button type="button" disabled={!file || !canSubmit || busy !== null} onClick={() => void upload()} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-[var(--accent-contrast)] disabled:opacity-50 sm:mx-auto sm:w-fit"><Upload aria-hidden="true" size={17} />{busy === 'upload' ? 'در حال ارسال…' : 'ارسال برای پردازش'}</button>
        </>}
      {error && <p role="alert" className="break-words text-sm text-negative">{error}</p>}
      {activeJob && <p className="text-xs leading-6 text-muted">یک فایل فعال دارید. می‌توانید این صفحه را ترک کنید؛ پردازش در سرور ادامه دارد.</p>}
      {query.isError && <p role="alert" className="text-sm text-negative">دریافت وضعیت جاری ناموفق بود. برای ارسال فایل، ابتدا وضعیت را به‌روزرسانی کنید.</p>}
      </div>
      <div className="grid min-w-0 gap-3 rounded-lg border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" aria-expanded={historyOpen} aria-controls="employee-import-history" onClick={() => setHistoryOpen(value => !value)} className="min-h-11 text-sm font-bold text-ink">تاریخچه ورود اکسل {historyOpen ? '▴' : '▾'}</button>
        <button type="button" className={buttonClass} disabled={query.isFetching || displayed.isFetching} onClick={() => { void query.refetch(); if (page > 1) void historyQuery.refetch() }}>به‌روزرسانی وضعیت</button>
      </div>
      {displayed.isPending && <p role="status" className="text-sm text-muted">در حال دریافت تاریخچه…</p>}
      {page > 1 && displayed.isError && <p role="alert" className="text-sm text-negative">دریافت تاریخچه ناموفق بود.</p>}
      {displayed.data?.results.length === 0 && <p className="text-sm text-muted">هنوز فایلی ارسال نشده است.</p>}
      <div id="employee-import-history" hidden={!historyOpen}>
      {historyOpen && <>
      {displayed.data && <ul aria-label="فهرست ورود اکسل" className="grid list-none gap-2 p-0">{displayed.data.results.map(job => <JobResult key={job.id} job={job} />)}</ul>}
      {(page > 1 || displayed.data?.next) && <div className="flex items-center justify-between gap-2">
        <button type="button" disabled={page === 1 || displayed.isFetching} className={buttonClass} onClick={() => setPage(current => current - 1)}>صفحه قبل</button>
        <span className="text-sm text-muted">{page.toLocaleString('fa-IR')}</span>
        <button type="button" disabled={!displayed.data?.next || displayed.isFetching} className={buttonClass} onClick={() => setPage(current => current + 1)}>صفحه بعد</button>
      </div>}
      </>}
      </div>
      </div>
    </section>
  )
}
