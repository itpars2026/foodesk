import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { startMaintenanceMonitoring } from '@/app/maintenance'

describe('Maintenance monitoring', () => {
  const fetchMock = vi.fn()
  const onMaintenance = vi.fn()

  let stop: (() => void) | undefined

  function response(enabled: boolean) {
    return {
      ok: true,
      json: async () => ({ enabled }),
    }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.resetAllMocks()
    vi.stubGlobal('fetch', fetchMock)

    vi.spyOn(document, 'hidden', 'get')
      .mockReturnValue(false)
  })

  afterEach(() => {
    stop?.()
    stop = undefined

    vi.clearAllTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('detects active maintenance immediately', async () => {
    fetchMock.mockResolvedValue(response(true))

    stop = startMaintenanceMonitoring(onMaintenance)

    await vi.advanceTimersByTimeAsync(0)

    expect(onMaintenance).toHaveBeenCalledTimes(1)
  })

  it('preserves normal operation when disabled', async () => {
    fetchMock.mockResolvedValue(response(false))

    stop = startMaintenanceMonitoring(onMaintenance)

    await vi.advanceTimersByTimeAsync(0)

    expect(onMaintenance).not.toHaveBeenCalled()
  })

  it('detects maintenance on the next polling cycle', async () => {
    fetchMock.mockResolvedValueOnce(response(false))
    fetchMock.mockResolvedValue(response(true))

    stop = startMaintenanceMonitoring(onMaintenance)

    await vi.advanceTimersByTimeAsync(0)

    expect(onMaintenance).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(30000)

    expect(onMaintenance).toHaveBeenCalledTimes(1)
  })

  it('does not interpret network errors as maintenance', async () => {
    fetchMock.mockRejectedValue(new Error('Network error'))

    stop = startMaintenanceMonitoring(onMaintenance)

    await vi.advanceTimersByTimeAsync(0)

    expect(onMaintenance).not.toHaveBeenCalled()
  })

  it('does not interpret unsuccessful responses as maintenance', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
    })

    stop = startMaintenanceMonitoring(onMaintenance)

    await vi.advanceTimersByTimeAsync(0)

    expect(onMaintenance).not.toHaveBeenCalled()
  })

  it('does not poll while the document is hidden', async () => {
    vi.spyOn(document, 'hidden', 'get')
      .mockReturnValue(true)

    stop = startMaintenanceMonitoring(onMaintenance)

    await vi.advanceTimersByTimeAsync(60000)

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('prevents duplicate monitoring instances', async () => {
    fetchMock.mockResolvedValue(response(false))

    stop = startMaintenanceMonitoring(onMaintenance)

    const second = startMaintenanceMonitoring(onMaintenance)

    await vi.advanceTimersByTimeAsync(0)

    expect(second).toBe(stop)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('stops polling after cleanup', async () => {
    fetchMock.mockResolvedValue(response(false))

    stop = startMaintenanceMonitoring(onMaintenance)

    await vi.advanceTimersByTimeAsync(0)

    stop()
    stop = undefined

    await vi.advanceTimersByTimeAsync(90000)

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not repeatedly trigger maintenance', async () => {
    fetchMock.mockResolvedValue(response(true))

    stop = startMaintenanceMonitoring(onMaintenance)

    await vi.advanceTimersByTimeAsync(90000)

    expect(onMaintenance).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('checks immediately when the browser reconnects', async () => {
    fetchMock.mockResolvedValueOnce(response(false))
    fetchMock.mockResolvedValue(response(true))

    stop = startMaintenanceMonitoring(onMaintenance)

    await vi.advanceTimersByTimeAsync(0)

    window.dispatchEvent(new Event('online'))

    await vi.advanceTimersByTimeAsync(0)

    expect(onMaintenance).toHaveBeenCalledTimes(1)
  })
})
