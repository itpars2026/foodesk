import { useEffect, useRef } from 'react'

import {
  useSessionMutationScope,
} from '../../app/sessionMutationScope'

import {
  useGroupMutationLock,
} from './useGroupMutationLock'

export function useGroupMutationGuard() {
  const scope = useSessionMutationScope()
  const lock = useGroupMutationLock()

  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  function canUpdateUI(): boolean {
    return mounted.current && scope.isActive()
  }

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
