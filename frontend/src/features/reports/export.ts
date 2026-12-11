import { downloadBlob } from '@/utils/downloadBlob'
import { apiClient } from '@/api/client'

import type { ReportDateRange } from './types'

export type ReportExcelFile = {
  blob: Blob
  filename: string
}

export async function fetchReportExcel(
  range: ReportDateRange,
  signal: AbortSignal,
): Promise<ReportExcelFile> {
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

  return {
    blob: response.data,
    filename: reportExcelFilename(response.headers['content-disposition']),
  }
}

export function reportExcelFilename(disposition: unknown): string {
  const match = typeof disposition === 'string'
    ? disposition.match(/(?:^|;)\s*filename\s*=\s*"?([^";]+)"?/i)
    : null

  const filename = match?.[1]?.trim()

  return filename &&
    /^daily-report-[0-9]{8}-[0-9]{8}-(?:[01][0-9]|2[0-3])[0-5][0-9]\.xlsx$/.test(filename)
    ? filename
    : 'daily-report.xlsx'
}

export function saveReportExcel(file: ReportExcelFile): void {
  downloadBlob(file.blob, file.filename)
}
