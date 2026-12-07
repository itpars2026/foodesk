import { useEffect, useRef } from 'react'
import {
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'

import {
  useSessionMutationScope,
} from '../../app/sessionMutationScope'

const submissionLocks =
  new WeakMap<QueryClient, symbol>()

export function useProfileSubmissionGuard() {
  const client = useQueryClient()
  const scope = useSessionMutationScope()

  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  function canUpdateUI() {
    return mounted.current && scope.isActive()
  }

  function beginSubmission() {
    if (
      !canUpdateUI() ||
      submissionLocks.has(client)
    ) {
      return null
    }

    const token = Symbol('profile-submission')

    submissionLocks.set(client, token)

    return () => {
      if (submissionLocks.get(client) === token) {
        submissionLocks.delete(client)
      }
    }
  }

  return {
    scope,
    canUpdateUI,
    beginSubmission,
  }
}
