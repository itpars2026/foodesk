import { apiClient } from '../../api/client'

import type { ReportDateRange } from './types'

export async function fetchReportExcel(
  range: ReportDateRange,
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted()

  const response = await apiClient.get<Blob>(
    '/reports/daily/export',
    {
      params: {
        from: range.from,
        to: range.to,
      },
      responseType: 'blob',
      signal,
    },
  )

  signal.throwIfAborted()

  return response.data
}

export function reportExcelFilename(
  date = new Date(),
): string {
  const parts = new Intl.DateTimeFormat(
    'en-US-u-ca-persian',
    {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    },
  ).formatToParts(date)

  const datePart = (type: string) =>
    parts.find((part) => part.type === type)?.value

  const exportDate =
    `${datePart('year')}-${datePart('month')}-${datePart('day')}`

  return `food-daily-report-${exportDate}.xlsx`
}

export function saveReportExcel(blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  try {
    link.href = url
    link.download = reportExcelFilename()

    document.body.appendChild(link)

    link.click()
  } finally {
    link.remove()
    URL.revokeObjectURL(url)
  }
}
