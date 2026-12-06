import { createContext, useContext } from 'react'

export function createSessionMutationScope() {
  const controller = new AbortController()
  const signal = controller.signal

  async function run<T>(
    operation: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    signal.throwIfAborted()

    try {
      const result = await operation(signal)

      signal.throwIfAborted()

      return result
    } catch (error) {
      signal.throwIfAborted()

      throw error
    }
  }

  return {
    signal,
    run,

    isActive() {
      return !signal.aborted
    },

    close() {
      controller.abort()
    },
  }
}

export type SessionMutationScope =
  ReturnType<typeof createSessionMutationScope>

export const SessionMutationContext =
  createContext<SessionMutationScope | null>(null)

export function useSessionMutationScope(): SessionMutationScope {
  const scope = useContext(SessionMutationContext)

  if (!scope) {
    throw new Error(
      'SessionMutationScope requires an authenticated session provider',
    )
  }

  return scope
}
