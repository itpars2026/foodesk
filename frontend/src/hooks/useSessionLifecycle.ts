import { useEffect, useRef } from 'react'

import {
  useSessionMutationScope,
} from '@/app/sessionMutationScope'

export function useSessionLifecycle() {
  const scope = useSessionMutationScope()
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

  return {
    scope,
    canUpdateUI,
  }
}
