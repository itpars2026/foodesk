import { useState } from 'react'
import {
  act,
  screen,
  waitFor,
} from '@testing-library/react'

import { http, HttpResponse } from 'msw'

import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import {
  renderWithQueryClient,
} from '@tests/support/queryClient'

import { server } from '@tests/support/server'

import {
  saveReportExcel,
} from '@/features/reports/export'

import {
  useReportExport,
} from '@/features/reports/hooks/useReportExport'

vi.mock('@/features/reports/export', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('@/features/reports/export')>()

  return {
    ...original,
    saveReportExcel: vi.fn(),
  }
})

const range = {
  from: '2026-11-22',
  to: '2026-12-07',
}

const endpoint = '*/api/v1/reports/daily/export'

function mockPendingExport() {
  let calls = 0
  let release!: () => void

  const pending = new Promise<void>(
    (resolve) => {
      release = resolve
    },
  )

  server.use(
    http.get(endpoint, async () => {
      calls += 1

      await pending

      return new HttpResponse(
        new Uint8Array([80, 75, 3, 4]),
        {
          headers: {
            'Content-Type':
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          },
        },
      )
    }),
  )

  return {
    release,

    get calls() {
      return calls
    },
  }
}

function setupExport() {
  let current!: ReturnType<
    typeof useReportExport
  >

  function Probe() {
    current = useReportExport()

    return (
      <div>
        <span data-testid="downloading">
          {String(current.downloading)}
        </span>

        <span data-testid="export-error">
          {current.error}
        </span>
      </div>
    )
  }

  const view = renderWithQueryClient(
    <Probe />,
  )

  return {
    ...view,

    get exporter() {
      return current
    },
  }
}

describe('Report export session safety', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('blocks duplicate exports while a request is pending', async () => {
    const mock = mockPendingExport()
    const view = setupExport()

    let operation!: Promise<void>

    try {
      act(() => {
        operation =
          view.exporter.download(range)

        void view.exporter.download(range)
        void view.exporter.download(range)
      })

      await waitFor(() => {
        expect(mock.calls).toBe(1)
      })

      expect(
        screen.getByTestId('downloading'),
      ).toHaveTextContent('true')

      await act(async () => {
        mock.release()

        await operation
      })

      expect(mock.calls).toBe(1)

      expect(
        saveReportExcel,
      ).toHaveBeenCalledTimes(1)

      expect(
        screen.getByTestId('downloading'),
      ).toHaveTextContent('false')

      console.info(
        'REPORT_EXCEL_DUPLICATE_BLOCKED=SUCCESS',
      )
    } finally {
      mock.release()
    }
  })

  it('does not download after session closure', async () => {
    const mock = mockPendingExport()
    const view = setupExport()

    let operation!: Promise<void>

    try {
      act(() => {
        operation =
          view.exporter.download(range)
      })

      await waitFor(() => {
        expect(mock.calls).toBe(1)
      })

      await act(async () => {
        view.mutationScope.close()
        mock.release()

        await operation
      })

      expect(
        saveReportExcel,
      ).not.toHaveBeenCalled()

      console.info(
        'REPORT_EXCEL_CLOSED_SESSION=SUCCESS',
      )
    } finally {
      mock.release()
    }
  })

  it('does not publish the file after page unmount', async () => {
    const mock = mockPendingExport()
    const view = setupExport()

    let operation!: Promise<void>

    try {
      act(() => {
        operation =
          view.exporter.download(range)
      })

      await waitFor(() => {
        expect(mock.calls).toBe(1)
      })

      view.unmount()

      mock.release()

      await operation

      expect(
        saveReportExcel,
      ).not.toHaveBeenCalled()

      console.info(
        'REPORT_EXCEL_UNMOUNT_SAFETY=SUCCESS',
      )
    } finally {
      mock.release()
    }
  })

  it('rejects invalid date ranges before sending HTTP requests', async () => {
    const mock = mockPendingExport()
    const view = setupExport()

    try {
      await act(async () => {
        await view.exporter.download({
          from: range.to,
          to: range.from,
        })
      })

      expect(mock.calls).toBe(0)

      expect(
        saveReportExcel,
      ).not.toHaveBeenCalled()

      expect(
        screen.getByTestId('export-error'),
      ).toHaveTextContent(
        'بازه تاریخ گزارش معتبر نیست.',
      )
    } finally {
      mock.release()
    }
  })

  it('releases the download lock after a server error', async () => {
    let calls = 0

    server.use(
      http.get(endpoint, () => {
        calls += 1

        return HttpResponse.json(
          { detail: 'Export unavailable' },
          { status: 503 },
        )
      }),
    )

    const view = setupExport()

    await act(async () => {
      await view.exporter.download(range)
    })

    expect(
      screen.getByTestId('downloading'),
    ).toHaveTextContent('false')

    expect(
      screen.getByTestId('export-error'),
    ).not.toBeEmptyDOMElement()

    await act(async () => {
      await view.exporter.download(range)
    })

    expect(calls).toBe(2)

    expect(
      saveReportExcel,
    ).not.toHaveBeenCalled()
  })
})

describe('Report export route navigation', () => {
  it('cancels the page export while the session remains active', async () => {
    vi.clearAllMocks()

    const mock = mockPendingExport()

    let operation!: Promise<void>

    function ExportPage() {
      const exporter = useReportExport()

      return (
        <button
          type="button"
          onClick={() => {
            operation = exporter.download(range)
          }}
        >
          Download
        </button>
      )
    }

    function NavigationProbe() {
      const [visible, setVisible] =
        useState(true)

      return (
        <>
          <button
            type="button"
            onClick={() => setVisible(false)}
          >
            Leave report
          </button>

          {visible && <ExportPage />}
        </>
      )
    }

    const view = renderWithQueryClient(
      <NavigationProbe />,
    )

    try {
      act(() => {
        screen.getByRole('button', {
          name: 'Download',
        }).click()
      })

      await waitFor(() => {
        expect(mock.calls).toBe(1)
      })

      act(() => {
        screen.getByRole('button', {
          name: 'Leave report',
        }).click()
      })

      expect(
        screen.queryByRole('button', {
          name: 'Download',
        }),
      ).not.toBeInTheDocument()

      expect(
        view.mutationScope.isActive(),
      ).toBe(true)

      await act(async () => {
        mock.release()

        await operation
      })

      expect(
        saveReportExcel,
      ).not.toHaveBeenCalled()

      expect(
        view.mutationScope.isActive(),
      ).toBe(true)

      console.info(
        'REPORT_EXCEL_ACTIVE_SESSION_NAVIGATION=SUCCESS',
      )
    } finally {
      mock.release()
    }
  })
})
