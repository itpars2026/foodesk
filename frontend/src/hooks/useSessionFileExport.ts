import {
  useEffect,
  useRef,
  useState,
} from 'react'

import {
  useSessionLifecycle,
} from './useSessionLifecycle'

import {
  getApiMessage,
} from '@/utils/errors'

type FileExportOptions<TArgs extends unknown[], TFile> = {
  fetchFile: (
    signal: AbortSignal,
    ...args: TArgs
  ) => Promise<TFile>
  saveFile: (file: TFile) => void
  validate?: (...args: TArgs) => string | undefined
}

export function useSessionFileExport<
  TArgs extends unknown[],
  TFile,
>({
  fetchFile,
  saveFile,
  validate,
}: FileExportOptions<TArgs, TFile>) {
  const {
    scope,
    canUpdateUI,
  } = useSessionLifecycle()

  const activeRequest =
    useRef<AbortController | null>(null)

  const [downloading, setDownloading] =
    useState(false)

  const [error, setError] = useState('')

  useEffect(() => {
    return () => {
      activeRequest.current?.abort()
      activeRequest.current = null
    }
  }, [])

  async function download(
    ...args: TArgs
  ): Promise<void> {
    if (
      !canUpdateUI() ||
      activeRequest.current
    ) {
      return
    }

    const validationError = validate?.(...args)

    if (validationError) {
      setError(validationError)
      return
    }

    const controller = new AbortController()

    activeRequest.current = controller

    setDownloading(true)
    setError('')

    function canUpdate(): boolean {
      return (
        canUpdateUI() &&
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

            return await fetchFile(
              controller.signal,
              ...args,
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

      saveFile(file)
    } catch (cause) {
      if (canUpdate()) {
        setError(getApiMessage(cause))
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null

        if (canUpdateUI()) {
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
