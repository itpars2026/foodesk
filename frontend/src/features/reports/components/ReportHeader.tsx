export default function ReportHeader() {
  return (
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
  )
}
