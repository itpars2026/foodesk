import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { downloadBlob } from '@/utils/downloadBlob'

describe('Shared blob download utility', () => {
  const createObjectURL = vi.fn()
  const revokeObjectURL = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()

    createObjectURL.mockReset()
    revokeObjectURL.mockReset()

    createObjectURL.mockReturnValue('blob:download')

    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL,
        revokeObjectURL,
      }),
    )
  })

  afterEach(() => {
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('downloads the file and removes the anchor', () => {
    const blob = new Blob(['excel'])

    const click = vi.spyOn(
      HTMLAnchorElement.prototype,
      'click',
    ).mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.isConnected).toBe(true)
      expect(this.download).toBe('report.xlsx')
      expect(this.href).toBe('blob:download')
    })

    downloadBlob(blob, 'report.xlsx')

    expect(click).toHaveBeenCalledTimes(1)
    expect(createObjectURL).toHaveBeenCalledWith(blob)
    expect(revokeObjectURL).toHaveBeenCalledWith(
      'blob:download',
    )

    expect(
      document.querySelector('a[download="report.xlsx"]'),
    ).toBeNull()

    console.info('BLOB_DOWNLOAD_CLEANUP=SUCCESS')
  })

  it('preserves delayed URL revocation', () => {
    vi.spyOn(
      HTMLAnchorElement.prototype,
      'click',
    ).mockImplementation(() => {})

    downloadBlob(
      new Blob(['history']),
      'history.xlsx',
      1000,
    )

    expect(revokeObjectURL).not.toHaveBeenCalled()

    vi.advanceTimersByTime(999)

    expect(revokeObjectURL).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)

    expect(revokeObjectURL).toHaveBeenCalledTimes(1)

    console.info('BLOB_DELAYED_REVOCATION=SUCCESS')
  })

  it('cleans up when the browser click fails', () => {
    vi.spyOn(
      HTMLAnchorElement.prototype,
      'click',
    ).mockImplementation(() => {
      throw new Error('Download failed')
    })

    expect(() =>
      downloadBlob(
        new Blob(['excel']),
        'failed.xlsx',
      ),
    ).toThrow('Download failed')

    expect(
      document.querySelector('a[download="failed.xlsx"]'),
    ).toBeNull()

    expect(revokeObjectURL).toHaveBeenCalledTimes(1)

    console.info('BLOB_FAILED_CLICK_CLEANUP=SUCCESS')
  })

  it('cleans up when filename generation fails', () => {
    expect(() =>
      downloadBlob(
        new Blob(['excel']),
        () => {
          throw new Error('Filename failed')
        },
      ),
    ).toThrow('Filename failed')

    expect(revokeObjectURL).toHaveBeenCalledTimes(1)

    console.info('BLOB_FAILED_FILENAME_CLEANUP=SUCCESS')
  })
})
