import ReportHeader from '@/features/reports/components/ReportHeader'
import ReportDateRangeForm from '@/features/reports/components/ReportDateRangeForm'
import ReportSummary from '@/features/reports/components/ReportSummary'
import ReportBuildingCard from '@/features/reports/components/ReportBuildingCard'
import EmptyState from '@/components/ui/EmptyState'
import ErrorMessage from '@/components/ui/ErrorMessage'

import { useReportPage } from '@/features/reports/hooks/useReportPage'

export default function ReportPage() {
  const {
    fromDate,
    toDate,
    appliedRange,
    buildings,
    selectedNumber,
    expandedDay,
    loading,
    loaded,
    reportError,
    downloading,
    error,
    rangeError,
    totalReservations,
    validRange,
    rangeMatches,
    canDownload,
    loadReport,
    downloadReport,
    updateFromDate,
    updateToDate,
    toggleBuilding,
    toggleDay,
  } = useReportPage()

  return (
    <section className="min-w-0" aria-labelledby="report-title">
      <ReportHeader />

      <ReportDateRangeForm
        fromDate={fromDate}
        toDate={toDate}
        updateFromDate={updateFromDate}
        updateToDate={updateToDate}
        loading={loading}
        downloading={downloading}
        validRange={validRange}
        canDownload={canDownload}
        loadReport={loadReport}
        downloadReport={downloadReport}
      />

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
          <ReportSummary
            appliedRange={appliedRange}
            totalReservations={totalReservations}
          />

          {buildings.length === 0 ? (
            <EmptyState
              title="رزروی برای ساختمان‌ها ثبت نشده"
              detail="در بازه انتخابی، رزرو فعال دارای شماره ساختمان وجود ندارد."
            />
          ) : (
            <div className="space-y-3">
              {buildings.map((building) => (
                <ReportBuildingCard
                  key={building.building_number}
                  building={building}
                  selectedNumber={selectedNumber}
                  expandedDay={expandedDay}
                  toggleBuilding={toggleBuilding}
                  toggleDay={toggleDay}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
