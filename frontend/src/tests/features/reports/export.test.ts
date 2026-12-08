import { http, HttpResponse } from 'msw'

import {
  describe,
  expect,
  it,
} from 'vitest'

import { server } from '@tests/support/server'

import {
  fetchReportExcel,
  reportExcelFilename,
} from '@/features/reports/export'

const endpoint = '*/api/v1/reports/daily/export'

const range = {
  from: '2026-11-22',
  to: '2026-12-07',
}

const excelType =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

describe('Report Excel export', () => {
  it('uses the existing endpoint and date range', async () => {
    let calls = 0

    server.use(
      http.get(endpoint, ({ request }) => {
        calls += 1

        const url = new URL(request.url)

        expect(
          url.searchParams.get('from'),
        ).toBe(range.from)

        expect(
          url.searchParams.get('to'),
        ).toBe(range.to)

        return new HttpResponse(
          new Uint8Array([80, 75, 3, 4]),
          {
            headers: {
              'Content-Type': excelType,
            },
          },
        )
      }),
    )

    const result = await fetchReportExcel(
      range,
      new AbortController().signal,
    )

    expect(result.size).toBe(4)
    expect(calls).toBe(1)
  })

  it('requests a fresh Excel file every time', async () => {
    let calls = 0

    server.use(
      http.get(endpoint, () => {
        calls += 1

        return new HttpResponse(
          new Uint8Array([80, 75, calls]),
          {
            headers: {
              'Content-Type': excelType,
            },
          },
        )
      }),
    )

    for (let index = 0; index < 3; index += 1) {
      await fetchReportExcel(
        range,
        new AbortController().signal,
      )
    }

    expect(calls).toBe(3)

    console.info(
      'REPORT_EXCEL_NO_CACHE=SUCCESS',
    )
  })

  it('preserves the Persian export filename', () => {
    expect(
      reportExcelFilename(
        new Date('2026-12-07T08:00:00Z'),
      ),
    ).toBe(
      'food-daily-report-1405-09-16.xlsx',
    )
  })

  it('does not send an already cancelled export', async () => {
    let calls = 0

    server.use(
      http.get(endpoint, () => {
        calls += 1
        return new HttpResponse(null)
      }),
    )

    const controller = new AbortController()

    controller.abort()

    await expect(
      fetchReportExcel(
        range,
        controller.signal,
      ),
    ).rejects.toMatchObject({
      name: 'AbortError',
    })

    expect(calls).toBe(0)
  })

  it('does not automatically retry failed exports', async () => {
    let calls = 0

    server.use(
      http.get(endpoint, () => {
        calls += 1

        return HttpResponse.json(
          {
            detail: 'Export unavailable',
          },
          { status: 503 },
        )
      }),
    )

    await expect(
      fetchReportExcel(
        range,
        new AbortController().signal,
      ),
    ).rejects.toBeDefined()

    expect(calls).toBe(1)
  })
})
