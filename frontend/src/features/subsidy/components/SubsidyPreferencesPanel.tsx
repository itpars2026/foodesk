import { useEffect, useRef } from 'react'

import { useSubsidyPreferences } from '@/features/subsidy/hooks/useSubsidyPreferences'
import { monthKey } from '@/features/subsidy/formatting'
import SubsidyMonthCard from './SubsidyMonthCard'
import SubsidyConfirmationDialog from './SubsidyConfirmationDialog'


export default function SubsidyPreferencesPanel({
  enabled = true,
}: {
  enabled?: boolean
}) {
  if (!enabled) return null

  return <EnabledSubsidyPreferencesPanel />
}

function EnabledSubsidyPreferencesPanel() {
  const {
    preferencesQuery,
    months,
    choices,
    setChoices,
    loading,
    loadError,
    savingKey,
    pendingMonth,
    setPendingMonth,
    error,
    setError,
    successKey,
    setSuccessKey,
    saveMonth,
  } = useSubsidyPreferences()

  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (pendingMonth && !dialog.open) {
      dialog.showModal()
    } else if (!pendingMonth && dialog.open) {
      dialog.close()
    }
  }, [pendingMonth, loading, loadError])

  if (loading && !preferencesQuery.data) {
    return <p role="status" className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">در حال دریافت تنظیمات یارانه…</p>
  }

  if (loadError) {
    return (
      <div className="rounded-lg border border-line bg-surface p-4">
        <p role="alert" className="text-sm text-negative">{loadError}</p>
        <button
          type="button"
          className="mt-3 min-h-10 rounded-lg border border-line px-4 text-sm"
          onClick={() => {
            void preferencesQuery.refetch()
          }}
        >
          تلاش مجدد
        </button>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-line bg-surface p-4 sm:p-5">
      <p className="mb-4 text-sm leading-7 text-muted">
        دریافت یارانه به‌صورت پیش‌فرض فعال است. می‌توانید برای هر ماه به‌صورت مستقل دریافت یارانه را غیرفعال کنید و هزینه غذا را آزاد بپردازید.
      </p>
      <div className="flex flex-col gap-4">
        {months.map((month, index) => {
          const key = monthKey(month)
          const checked = choices[key] ?? month.receive_subsidy
          const busy = savingKey !== null || preferencesQuery.isFetching
          return (
            <SubsidyMonthCard
              key={key}
              month={month}
              index={index}
              checked={checked}
              busy={busy}
              savingKey={savingKey}
              successKey={successKey}
              setChoices={setChoices}
              setError={setError}
              setSuccessKey={setSuccessKey}
              setPendingMonth={setPendingMonth}
            />
          )
        })}
      </div>
      <SubsidyConfirmationDialog
        dialogRef={dialogRef}
        pendingMonth={pendingMonth}
        choices={choices}
        savingKey={savingKey}
        error={error}
        confirmationBlocked={
          preferencesQuery.isFetching ||
          !preferencesQuery.isSuccess
        }
        setPendingMonth={setPendingMonth}
        setError={setError}
        saveMonth={saveMonth}
      />
      {error && !pendingMonth && (
        <p role="alert" className="mt-4 text-sm text-negative">{error}</p>
      )}
    </div>
  )
}
