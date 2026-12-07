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
  fetchReportExcel,
  saveReportExcel,
} from './export'

import type {
  ReportDateRange,
} from './types'

export function useReportExport() {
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

  async function download(
    range: ReportDateRange,
  ): Promise<void> {
    if (
      !mounted.current ||
      !scope.isActive() ||
      activeRequest.current
    ) {
      return
    }

    if (
      !range.from ||
      !range.to ||
      range.from > range.to
    ) {
      setError('بازه تاریخ گزارش معتبر نیست.')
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
      const blob = await scope.run(
        async (sessionSignal) => {
          const abort = () => controller.abort()

          sessionSignal.addEventListener(
            'abort',
            abort,
            { once: true },
          )

          try {
            sessionSignal.throwIfAborted()

            return await fetchReportExcel(
              range,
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

      saveReportExcel(blob)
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
