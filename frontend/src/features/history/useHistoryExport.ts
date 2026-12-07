import {
  useEffect,
  useRef,
  useState,
} from 'react'

import {
  useSessionMutationScope,
} from '../../app/sessionMutationScope'

import {
  getApiMessage,
} from '../../utils/errors'

import {
  fetchHistoryExcel,
  saveHistoryExcel,
} from './export'

export function useHistoryExport() {
  const scope = useSessionMutationScope()

  const mounted = useRef(false)

  const activeRequest =
    useRef<AbortController | null>(null)

  const [downloading, setDownloading] =
    useState(false)

  const [error, setError] = useState('')

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false

      activeRequest.current?.abort()
      activeRequest.current = null
    }
  }, [])

  async function download(): Promise<void> {
    if (
      !mounted.current ||
      !scope.isActive() ||
      activeRequest.current
    ) {
      return
    }

    const controller = new AbortController()

    activeRequest.current = controller

    setDownloading(true)
    setError('')

    function canUpdate(): boolean {
      return (
        mounted.current &&
        scope.isActive() &&
        !controller.signal.aborted &&
        activeRequest.current === controller
      )
    }

    try {
      const file = await scope.run(
        async (sessionSignal) => {
          const abort = () => controller.abort()

          sessionSignal.addEventListener(
            'abort',
            abort,
            { once: true },
          )

          try {
            sessionSignal.throwIfAborted()

            return await fetchHistoryExcel(
              controller.signal,
            )
          } finally {
            sessionSignal.removeEventListener(
              'abort',
              abort,
            )
          }
        },
      )

      if (!canUpdate()) return

      saveHistoryExcel(file)
    } catch (cause) {
      if (canUpdate()) {
        setError(getApiMessage(cause))
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null

        if (
          mounted.current &&
          scope.isActive()
        ) {
          setDownloading(false)
        }
      }
    }
  }

  return {
    downloading,
    error,
    clearError: () => setError(''),
    download,
  }
}
