import {
  useSessionFileExport,
} from '@/hooks/useSessionFileExport'

import {
  fetchReportExcel,
  saveReportExcel,
} from '@/features/reports/export'

import type { ReportExcelFile } from '@/features/reports/export'

import type {
  ReportDateRange,
} from '@/features/reports/types'

export function useReportExport() {
  return useSessionFileExport<[ReportDateRange], ReportExcelFile>({
    fetchFile: (signal, range) =>
      fetchReportExcel(range, signal),

    saveFile: saveReportExcel,

    validate: (range) =>
      !range.from ||
      !range.to ||
      range.from > range.to
        ? 'بازه تاریخ گزارش معتبر نیست.'
        : undefined,
  })
}
