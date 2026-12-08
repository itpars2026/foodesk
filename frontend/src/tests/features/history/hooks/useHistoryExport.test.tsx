import { useState } from 'react'

import {
  act,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react'

import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import {
  renderWithQueryClient,
} from '@tests/support/queryClient'

import * as excel from '@/features/history/export'
import { useHistoryExport } from '@/features/history/hooks/useHistoryExport'

const file = {
  blob: new Blob(['history']),
  filename: '001004-1405-09.xlsx',
}

function ExportProbe() {
  const {
    download,
    downloading,
    error,
  } = useHistoryExport()

  return (
    <>
      <button onClick={() => void download()}>
        Download history
      </button>

      <div data-testid="busy">
        {String(downloading)}
      </div>

      {error && <div role="alert">{error}</div>}
    </>
  )
}

function NavigationHarness() {
  const [visible, setVisible] = useState(true)

  return (
    <>
      <button onClick={() => setVisible(false)}>
        Leave history
      </button>

      {visible && <ExportProbe />}
    </>
  )
}

function pendingDownload() {
  let release!: () => void

  const pending = new Promise<
    excel.HistoryExcelFile
  >(resolve => {
    release = () => resolve(file)
  })

  const fetch = vi.spyOn(
    excel,
    'fetchHistoryExcel',
  ).mockImplementation(() => pending)

  const save = vi.spyOn(
    excel,
    'saveHistoryExcel',
  ).mockImplementation(() => undefined)

  return { fetch, save, release }
}

function startDownload() {
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Download history',
    }),
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('History export session safety', () => {
  it('blocks duplicate downloads before React rerenders', async () => {
    const { fetch, save, release } = pendingDownload()

    renderWithQueryClient(<ExportProbe />)

    try {
      act(() => {
        startDownload()
        startDownload()
        startDownload()
      })

      expect(fetch).toHaveBeenCalledTimes(1)

      await act(async () => {
        release()
      })

      await waitFor(() => {
        expect(save).toHaveBeenCalledTimes(1)

        expect(
          screen.getByTestId('busy'),
        ).toHaveTextContent('false')
      })

      expect(save).toHaveBeenCalledWith(file)

      console.info('HISTORY_EXCEL_DUPLICATE_BLOCKED=SUCCESS')
    } finally {
      release()
    }
  })

  it('does not publish files after session closure', async () => {
    const { fetch, save, release } = pendingDownload()

    const { mutationScope } =
      renderWithQueryClient(<ExportProbe />)

    try {
      startDownload()

      await waitFor(() => {
        expect(fetch).toHaveBeenCalledTimes(1)
      })

      const signal = fetch.mock.calls[0][0]

      await act(async () => {
        mutationScope.close()

        expect(signal.aborted).toBe(true)

        release()
      })

      expect(save).not.toHaveBeenCalled()

      console.info('HISTORY_EXCEL_SESSION_CLOSED=SUCCESS')
    } finally {
      release()
    }
  })

  it('cancels downloads on route navigation while the session remains active', async () => {
    const { fetch, save, release } = pendingDownload()

    const { mutationScope } =
      renderWithQueryClient(<NavigationHarness />)

    try {
      startDownload()

      await waitFor(() => {
        expect(fetch).toHaveBeenCalledTimes(1)
      })

      const signal = fetch.mock.calls[0][0]

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Leave history',
        }),
      )

      expect(mutationScope.isActive()).toBe(true)

      expect(signal.aborted).toBe(true)

      await act(async () => {
        release()
      })

      expect(save).not.toHaveBeenCalled()

      console.info('HISTORY_EXCEL_NAVIGATION_SAFETY=SUCCESS')
    } finally {
      release()
    }
  })

  it('does not start a download in a closed session', () => {
    const fetch = vi.spyOn(
      excel,
      'fetchHistoryExcel',
    )

    const { mutationScope } =
      renderWithQueryClient(<ExportProbe />)

    mutationScope.close()

    startDownload()

    expect(fetch).not.toHaveBeenCalled()

    console.info('HISTORY_EXCEL_CLOSED_SESSION_BLOCKED=SUCCESS')
  })

  it('allows another download after a failed request', async () => {
    const fetch = vi.spyOn(
      excel,
      'fetchHistoryExcel',
    ).mockRejectedValueOnce(
      new Error('Unavailable'),
    ).mockResolvedValueOnce(file)

    const save = vi.spyOn(
      excel,
      'saveHistoryExcel',
    ).mockImplementation(() => undefined)

    renderWithQueryClient(<ExportProbe />)

    startDownload()

    expect(
      await screen.findByRole('alert'),
    ).toBeInTheDocument()

    await waitFor(() => {
      expect(
        screen.getByTestId('busy'),
      ).toHaveTextContent('false')
    })

    startDownload()

    await waitFor(() => {
      expect(save).toHaveBeenCalledWith(file)
    })

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenCalledTimes(1)

    expect(
      screen.queryByRole('alert'),
    ).not.toBeInTheDocument()

    console.info('HISTORY_EXCEL_FAILURE_RECOVERY=SUCCESS')
  })
})
