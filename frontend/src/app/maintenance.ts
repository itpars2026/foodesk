let reloading = false
let stopMonitoring: (() => void) | null = null

export function enterMaintenance(): void {
  if (reloading) return

  reloading = true
  window.location.reload()
}

export function startMaintenanceMonitoring(
  onMaintenance: () => void = enterMaintenance,
): () => void {
  if (stopMonitoring) return stopMonitoring

  let checking = false
  let stopped = false
  let detected = false

  const controller = new AbortController()

  async function check(): Promise<void> {
    if (
      checking ||
      stopped ||
      detected ||
      reloading ||
      document.hidden
    ) return

    checking = true

    const requestController = new AbortController()
    const abortRequest = () => requestController.abort()

    controller.signal.addEventListener(
      'abort',
      abortRequest,
      { once: true },
    )

    const timer = window.setTimeout(
      abortRequest,
      10000,
    )

    try {
      const response = await fetch('/__maintenance_status', {
        cache: 'no-store',
        credentials: 'same-origin',
        signal: requestController.signal,
      })

      if (!response.ok || stopped) return

      const data: unknown = await response.json()

      if (
        !stopped &&
        data &&
        typeof data === 'object' &&
        'enabled' in data &&
        data.enabled === true
      ) {
        detected = true
        onMaintenance()
      }
    } catch {
      // Network failures are not maintenance mode.
    } finally {
      window.clearTimeout(timer)
      controller.signal.removeEventListener(
        'abort',
        abortRequest,
      )
      checking = false
    }
  }

  const onOnline = () => void check()

  const onVisibilityChange = () => {
    if (!document.hidden) void check()
  }

  const interval = window.setInterval(
    () => void check(),
    30000,
  )

  window.addEventListener('online', onOnline)

  document.addEventListener(
    'visibilitychange',
    onVisibilityChange,
  )

  stopMonitoring = () => {
    stopped = true

    controller.abort()
    window.clearInterval(interval)

    window.removeEventListener('online', onOnline)

    document.removeEventListener(
      'visibilitychange',
      onVisibilityChange,
    )

    stopMonitoring = null
  }

  void check()

  return stopMonitoring
}
