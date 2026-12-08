import {
  createSessionLock,
} from '@/app/sessionLock'

import {
  useScopedMutationLock,
} from '@/hooks/useScopedMutationLock'

import {
  groupMutationKeys,
} from '@/features/groups/mutations'

const sessionLocks = createSessionLock()

export function useGroupMutationLock() {
  return useScopedMutationLock(
    sessionLocks,
    groupMutationKeys.all,
  )
}
