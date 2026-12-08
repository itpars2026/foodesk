import HistoryHeader from '@/features/history/components/HistoryHeader'
import HistoryMonthSection from '@/features/history/components/HistoryMonthSection'
import { useHistoryPage } from '@/features/history/hooks/useHistoryPage'

import EmptyState from '@/components/ui/EmptyState'
import ErrorMessage from '@/components/ui/ErrorMessage'
import LoadingRows from '@/components/ui/LoadingRows'

export default function HistoryPage() {
  const {
    subsidyEnabled,
    subsidyStatuses,
    loading,
    exporting,
    error,
    canExport,
    downloadHistory,
    months,
  } = useHistoryPage()

  return (
    <section className="min-w-0" aria-labelledby="history-title">
      <HistoryHeader
        exporting={exporting}
        canExport={canExport}
        downloadHistory={downloadHistory}
      />

      {error && <ErrorMessage message={error} />}

      {loading ? (
        <LoadingRows />
      ) : months.length === 0 && !error ? (
        <EmptyState
          title="هنوز رزروی ثبت نکرده‌ای"
          detail="از صفحه رزرو هفته می‌توانی غذای روزها را انتخاب کنی."
        />
      ) : (
        <div className="grid gap-4">
          {months.map((month) => (
            <HistoryMonthSection
              key={month.key}
              month={month}
              subsidyEnabled={subsidyEnabled}
              subsidyStatuses={subsidyStatuses}
            />
          ))}
        </div>
      )}
    </section>
  )
}
