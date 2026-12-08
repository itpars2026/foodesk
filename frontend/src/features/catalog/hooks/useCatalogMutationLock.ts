import {
  createSessionLock,
} from '@/app/sessionLock'

import {
  useScopedMutationLock,
} from '@/hooks/useScopedMutationLock'

import {
  catalogMutationKeys,
} from '@/features/catalog/mutations'

const sessionLocks = createSessionLock()

export function useCatalogMutationLock() {
  return useScopedMutationLock(
    sessionLocks,
    catalogMutationKeys.all,
  )
}
