import {
  useQueryClient,
} from '@tanstack/react-query'

import {
  useSessionLifecycle,
} from '@/hooks/useSessionLifecycle'

import {
  createSessionLock,
} from '@/app/sessionLock'

const submissionLocks = createSessionLock()

export function useProfileSubmissionGuard() {
  const client = useQueryClient()

  const {
    scope,
    canUpdateUI,
  } = useSessionLifecycle()

  function beginSubmission() {
    if (!canUpdateUI()) {
      return null
    }

    const token = Symbol('profile-submission')

    if (!submissionLocks.acquire(client, token)) {
      return null
    }

    return () => {
      submissionLocks.release(client, token)
    }
  }

  return {
    scope,
    canUpdateUI,
    beginSubmission,
  }
}
