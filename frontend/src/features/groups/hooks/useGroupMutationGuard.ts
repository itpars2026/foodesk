import {
  useSessionLifecycle,
} from '@/hooks/useSessionLifecycle'

import {
  useGroupMutationLock,
} from './useGroupMutationLock'

export function useGroupMutationGuard() {
  const { canUpdateUI } = useSessionLifecycle()
  const lock = useGroupMutationLock()

  function acquire(): boolean {
    return canUpdateUI() && lock.acquire()
  }

  return {
    busy: lock.busy,
    acquire,
    release: lock.release,
    canUpdateUI,
  }
}
