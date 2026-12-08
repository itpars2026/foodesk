import { useQuery } from '@tanstack/react-query'

import { useBranding } from '@/app/branding'
import { getApiMessage } from '@/utils/errors'

import { historyQueries } from '@/features/history/queries'
import { groupByPersianMonth } from '@/features/history/selectors'
import { useHistoryExport } from './useHistoryExport'

export function useHistoryPage() {
  const { features } = useBranding()
  const subsidyEnabled = features.monthly_subsidy_enabled
  const historyQuery = useQuery(
    historyQueries.reservations(),
  )

  const subsidyQuery = useQuery(
    historyQueries.subsidies(subsidyEnabled),
  )

  const reservations = historyQuery.data ?? []

  const subsidyStatuses =
    subsidyEnabled &&
    subsidyQuery.isSuccess
      ? Object.fromEntries(
          subsidyQuery.data.months.map(month => [
            month.jalali_month,
            month.status,
          ]),
        )
      : {}

  const loading = historyQuery.isFetching

  const {
    downloading: exporting,
    error: exportError,
    download,
  } = useHistoryExport()

  const error = historyQuery.error
    ? getApiMessage(historyQuery.error)
    : exportError

  const canExport =
    !loading &&
    !exporting &&
    historyQuery.isSuccess &&
    reservations.length > 0

  async function downloadHistory() {
    if (!canExport) return

    await download()
  }

  const months = groupByPersianMonth(reservations)

  return {
    subsidyEnabled,
    subsidyStatuses,
    loading,
    exporting,
    error,
    canExport,
    downloadHistory,
    months,
  }
}
