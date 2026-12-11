import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { saveReportExcel } from '@/features/reports/export'

describe('Report Excel browser resource cleanup', () => {
  const createObjectURL = vi.fn(
    () => 'blob:report-test',
  )

  const revokeObjectURL = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()

    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = createObjectURL
        static revokeObjectURL = revokeObjectURL
      },
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('creates a temporary download and releases its resources', () => {
    let filename = ''
    let href = ''

    const click = vi.spyOn(
      HTMLAnchorElement.prototype,
      'click',
    ).mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      filename = this.download
      href = this.href

      expect(this.isConnected).toBe(true)
    })

    const blob = new Blob(
      ['test-excel'],
      {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
    )

    saveReportExcel({ blob, filename: 'daily-report-14050914-14050917-1645.xlsx' })

    expect(createObjectURL).toHaveBeenCalledWith(blob)
    expect(click).toHaveBeenCalledTimes(1)

    expect(filename).toBe('daily-report-14050914-14050917-1645.xlsx')

    expect(href).toBe('blob:report-test')

    expect(revokeObjectURL).toHaveBeenCalledWith(
      'blob:report-test',
    )

    expect(
      document.querySelector(
        'a[href="blob:report-test"]',
      ),
    ).toBeNull()

    console.info(
      'REPORT_EXCEL_OBJECT_URL_CLEANUP=SUCCESS',
    )
  })

  it('releases resources even when triggering download fails', () => {
    vi.spyOn(
      HTMLAnchorElement.prototype,
      'click',
    ).mockImplementation(() => {
      throw new Error('Download failed')
    })

    expect(() =>
      saveReportExcel({ blob: new Blob(['test']), filename: 'daily-report.xlsx' }),
    ).toThrow('Download failed')

    expect(revokeObjectURL).toHaveBeenCalledTimes(1)

    expect(
      document.querySelector(
        'a[href="blob:report-test"]',
      ),
    ).toBeNull()
  })
})
