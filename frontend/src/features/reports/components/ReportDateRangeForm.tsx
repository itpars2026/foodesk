import JalaliDatePicker from '@/components/ui/JalaliDatePicker'
import { buttonClass } from '@/components/ui/buttonStyles'
import type { useReportPage } from '@/features/reports/hooks/useReportPage'

type ReportDateRangeFormProps = Pick<
  ReturnType<typeof useReportPage>,
  | 'fromDate'
  | 'toDate'
  | 'updateFromDate'
  | 'updateToDate'
  | 'loading'
  | 'downloading'
  | 'validRange'
  | 'canDownload'
  | 'loadReport'
  | 'downloadReport'
>

export default function ReportDateRangeForm({
  fromDate,
  toDate,
  updateFromDate,
  updateToDate,
  loading,
  downloading,
  validRange,
  canDownload,
  loadReport,
  downloadReport,
}: ReportDateRangeFormProps) {
  return (
<form
        className="flex flex-wrap items-end gap-3 rounded-[var(--radius)] border border-line bg-surface p-4 max-[680px]:flex-col max-[680px]:items-stretch"
        onSubmit={(event) => void loadReport(event)}
      >
        <fieldset className="min-w-[180px] border-0 p-0 max-[680px]:min-w-0">
          <legend className="mb-2 text-sm font-semibold text-ink">
            از تاریخ
          </legend>
          <JalaliDatePicker
            onChange={updateFromDate}
            required
            value={fromDate}
          />
        </fieldset>

        <fieldset className="min-w-[180px] border-0 p-0 max-[680px]:min-w-0">
          <legend className="mb-2 text-sm font-semibold text-ink">
            تا تاریخ
          </legend>
          <JalaliDatePicker
            onChange={updateToDate}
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
  )
}
