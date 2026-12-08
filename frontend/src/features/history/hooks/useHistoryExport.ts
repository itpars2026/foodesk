import {
  useSessionFileExport,
} from '@/hooks/useSessionFileExport'

import {
  fetchHistoryExcel,
  saveHistoryExcel,
  type HistoryExcelFile,
} from '@/features/history/export'

export function useHistoryExport() {
  return useSessionFileExport<[], HistoryExcelFile>({
    fetchFile: fetchHistoryExcel,
    saveFile: saveHistoryExcel,
  })
}
