import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/app/queryKeys'
import { jalaliMonthStartISO } from '@/components/ui/JalaliDatePicker'
import { dateToIso } from '@/utils/date'
import { getApiMessage } from '@/utils/errors'

import { reportQueries } from '@/features/reports/queries'
import type { ReportDateRange } from '@/features/reports/types'
import { useReportExport } from './useReportExport'

export function useReportPage() {
  const queryClient = useQueryClient()
  const today = dateToIso(new Date())
  const firstDay = jalaliMonthStartISO(today)

  const [fromDate, setFromDate] = useState(firstDay)
  const [toDate, setToDate] = useState(today)
  const [appliedRange, setAppliedRange] =
    useState<ReportDateRange>({
      from: firstDay,
      to: today,
    })

  const reportQuery = useQuery(
    reportQueries.buildings(
      appliedRange.from,
      appliedRange.to,
    ),
  )

  const buildings = reportQuery.data?.buildings ?? []
  const [selectedNumber, setSelectedNumber] = useState<string | null>(null)
  const [expandedDay, setExpandedDay] = useState<string | null>(null)
  const loading =
    reportQuery.isPending || reportQuery.isFetching
  const loaded = reportQuery.isSuccess
  const reportError = reportQuery.isError
    ? getApiMessage(reportQuery.error)
    : ''
  const {
    downloading,
    error,
    clearError,
    download,
  } = useReportExport()
  const [rangeError, setRangeError] = useState('')

  const totalReservations = buildings.reduce(
    (sum, building) => sum + building.reserved_count,
    0,
  )

  const validRange = Boolean(
    fromDate &&
    toDate &&
    fromDate <= toDate
  )

  const rangeMatches =
    fromDate === appliedRange.from &&
    toDate === appliedRange.to

  const canDownload =
    validRange &&
    rangeMatches &&
    loaded &&
    !loading &&
    !reportError &&
    !rangeError &&
    !downloading

  async function loadReport(event?: FormEvent) {
    event?.preventDefault()

    if (downloading) return

    clearError()
    setRangeError('')

    if (!fromDate || !toDate || fromDate > toDate) {
      setRangeError(
        'بازه تاریخ گزارش معتبر نیست.',
      )
      return
    }

    setSelectedNumber(null)
    setExpandedDay(null)

    if (
      fromDate === appliedRange.from &&
      toDate === appliedRange.to
    ) {
      await queryClient.cancelQueries({
        queryKey: queryKeys.reports.buildings(
          appliedRange.from,
          appliedRange.to,
        ),
        exact: true,
      })

      await reportQuery.refetch({
        cancelRefetch: true,
      })
      return
    }

    setAppliedRange({
      from: fromDate,
      to: toDate,
    })
  }

  async function downloadReport() {
    if (!canDownload) return

    await download(appliedRange)
  }

  function updateFromDate(value: string) {
    setFromDate(value)
    setRangeError('')
    clearError()
  }

  function updateToDate(value: string) {
    setToDate(value)
    setRangeError('')
    clearError()
  }

  function toggleBuilding(buildingNumber: string) {
    setSelectedNumber(
      selectedNumber === buildingNumber
        ? null
        : buildingNumber,
    )

    setExpandedDay(null)
  }

  function toggleDay(dayKey: string) {
    setExpandedDay(
      expandedDay === dayKey ? null : dayKey,
    )
  }

  return {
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
  }
}
