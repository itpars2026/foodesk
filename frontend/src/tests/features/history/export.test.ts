import { http, HttpResponse } from 'msw'

import {
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { server } from '@tests/support/server'

import {
  fetchHistoryExcel,
  historyExcelFilename,
  saveHistoryExcel,
} from '@/features/history/export'

describe('History Excel filename safety', () => {
  it.each([
    '001004-1405-09.xlsx',
    'employee_1001-1405-12.xlsx',
    'A-1001-1405-01.xlsx',
  ])('preserves valid filenames: %s', filename => {
    expect(
      historyExcelFilename(
        `attachment; filename="${filename}"`,
      ),
    ).toBe(filename)
  })

  it.each([
    undefined,
    '',
    'attachment; filename="../../private.xlsx"',
    'attachment; filename="1001-1405-13.xlsx"',
    'attachment; filename="1001-1405-00.xlsx"',
    'attachment; filename="1001-1405-09.exe"',
    'attachment; filename="other.xlsx"',
  ])('uses the safe fallback for %s', disposition => {
    expect(
      historyExcelFilename(disposition),
    ).toBe('reservation-history.xlsx')
  })
})

describe('History Excel HTTP contracts', () => {
  it('fetches a fresh file for every export', async () => {
    let requests = 0

    server.use(
      http.get(
        '*/api/v1/reservations/history-export',
        () => {
          requests += 1

          return new HttpResponse(
            new Uint8Array([
              80, 75, 3, 4, requests,
            ]),
            {
              headers: {
                'Content-Type':
                  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Disposition':
                  'attachment; filename="001004-1405-09.xlsx"',
              },
            },
          )
        },
      ),
    )

    const controller = new AbortController()

    const first = await fetchHistoryExcel(
      controller.signal,
    )

    const second = await fetchHistoryExcel(
      controller.signal,
    )

    expect(requests).toBe(2)

    expect(first.filename).toBe(
      '001004-1405-09.xlsx',
    )

    expect(second.filename).toBe(
      first.filename,
    )

    expect(first.blob).not.toBe(second.blob)
    expect(first.blob.size).toBe(5)
    expect(second.blob.size).toBe(5)

    console.info('HISTORY_EXCEL_NO_QUERY_CACHE=SUCCESS')
  })

  it('does not request Excel with an aborted signal', async () => {
    let requests = 0

    server.use(
      http.get(
        '*/api/v1/reservations/history-export',
        () => {
          requests += 1

          return new HttpResponse(
            new Uint8Array([80, 75, 3, 4]),
          )
        },
      ),
    )

    const controller = new AbortController()

    controller.abort()

    await expect(
      fetchHistoryExcel(controller.signal),
    ).rejects.toMatchObject({
      name: 'AbortError',
    })

    expect(requests).toBe(0)

    console.info('HISTORY_EXCEL_ABORTED_REQUEST_BLOCKED=SUCCESS')
  })

  it('propagates HTTP errors without retrying', async () => {
    let requests = 0

    server.use(
      http.get(
        '*/api/v1/reservations/history-export',
        () => {
          requests += 1

          return HttpResponse.json(
            { detail: 'Unavailable' },
            { status: 503 },
          )
        },
      ),
    )

    await expect(
      fetchHistoryExcel(
        new AbortController().signal,
      ),
    ).rejects.toBeDefined()

    expect(requests).toBe(1)

    console.info('HISTORY_EXCEL_NO_AUTO_RETRY=SUCCESS')
  })
})

describe('History Excel browser resources', () => {
  it('removes its download link and releases the object URL', () => {
    vi.useFakeTimers()

    const createObjectURL = vi.fn(
      () => 'blob:history-test',
    )

    const revokeObjectURL = vi.fn()

    const originalCreate = Object.getOwnPropertyDescriptor(
      URL, 'createObjectURL',
    )

    const originalRevoke = Object.getOwnPropertyDescriptor(
      URL, 'revokeObjectURL',
    )

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    })

    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    })

    const click = vi.spyOn(
      HTMLAnchorElement.prototype,
      'click',
    ).mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe(
        '001004-1405-09.xlsx',
      )

      expect(this.href).toBe(
        'blob:history-test',
      )
    })

    try {
      saveHistoryExcel({
        blob: new Blob(['test']),
        filename: '001004-1405-09.xlsx',
      })

      expect(createObjectURL).toHaveBeenCalledTimes(1)
      expect(click).toHaveBeenCalledTimes(1)

      expect(
        document.querySelector(
          'a[download="001004-1405-09.xlsx"]',
        ),
      ).toBeNull()

      expect(revokeObjectURL).not.toHaveBeenCalled()

      vi.advanceTimersByTime(1000)

      expect(revokeObjectURL).toHaveBeenCalledWith(
        'blob:history-test',
      )

      expect(revokeObjectURL).toHaveBeenCalledTimes(1)

      console.info('HISTORY_EXCEL_RESOURCE_CLEANUP=SUCCESS')
    } finally {
      click.mockRestore()
      vi.useRealTimers()

      if (originalCreate) {
        Object.defineProperty(
          URL, 'createObjectURL', originalCreate,
        )
      } else {
        Reflect.deleteProperty(URL, 'createObjectURL')
      }

      if (originalRevoke) {
        Object.defineProperty(
          URL, 'revokeObjectURL', originalRevoke,
        )
      } else {
        Reflect.deleteProperty(URL, 'revokeObjectURL')
      }
    }
  })
})
