import { Download } from 'lucide-react'

type HistoryHeaderProps = {
  exporting: boolean
  canExport: boolean
  downloadHistory: () => Promise<void>
}

export default function HistoryHeader({
  exporting,
  canExport,
  downloadHistory,
}: HistoryHeaderProps) {
  return (
<header className="relative mb-6">
        <p className="mb-2 text-xs font-bold text-accent">
          حساب من
        </p>
        <h1
          className="m-0 text-3xl font-bold text-ink"
          id="history-title"
        >
          سوابق رزرو
        </h1>
        <p className="mt-2 text-sm leading-7 text-muted">
          خلاصه ماهانه و جزئیات رزروها با قیمت‌های ثبت‌شده
        </p>

        <button
          type="button"
          aria-label="دانلود Excel تمام سوابق"
          title="دانلود Excel تمام سوابق"
          onClick={() => void downloadHistory()}
          disabled={!canExport}
          className="absolute left-0 top-0 inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-sm font-semibold text-accent shadow-sm transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download size={17} aria-hidden="true" />
          <span>{exporting ? 'در حال دریافت...' : 'خروجی اکسل'}</span>
        </button>
      </header>
  )
}
