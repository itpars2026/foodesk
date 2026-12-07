import { apiClient } from '../../api/client'

export type HistoryExcelFile = {
  blob: Blob
  filename: string
}

export function historyExcelFilename(
  disposition: unknown,
): string {
  const match = typeof disposition === 'string'
    ? disposition.match(/filename="?([^";]+)"?/i)
    : null

  const filename = match?.[1]?.trim()

  return filename &&
    /^[a-zA-Z0-9_-]+-[0-9]{4}-(0[1-9]|1[0-2])\.xlsx$/.test(filename)
    ? filename
    : 'reservation-history.xlsx'
}

export async function fetchHistoryExcel(
  signal: AbortSignal,
): Promise<HistoryExcelFile> {
  signal.throwIfAborted()

  const response = await apiClient.get<Blob>(
    '/reservations/history-export',
    {
      responseType: 'blob',
      signal,
    },
  )

  signal.throwIfAborted()

  return {
    blob: response.data,
    filename: historyExcelFilename(
      response.headers['content-disposition'],
    ),
  }
}

export function saveHistoryExcel(
  file: HistoryExcelFile,
): void {
  const anchor = document.createElement('a')
  const objectUrl = URL.createObjectURL(file.blob)

  try {
    anchor.href = objectUrl
    anchor.download = file.filename

    document.body.appendChild(anchor)

    anchor.click()
  } finally {
    anchor.remove()

    window.setTimeout(
      () => URL.revokeObjectURL(objectUrl),
      1000,
    )
  }
}
