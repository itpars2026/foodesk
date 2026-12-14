import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/app/queryKeys'
import { createSessionLock } from '@/app/sessionLock'
import { useSessionLifecycle } from '@/hooks/useSessionLifecycle'

import { resetEmployeePassword, updateEmployee, updateEmployeeGroups, updateEmployeeViewerRole } from '../api'
import type { EmployeeGroupChanges, EmployeePasswordReset, EmployeeUpdate } from '../api'

const locks = createSessionLock()

export type EmployeeMutationOutcome = 'saved' | 'busy' | 'inactive'

export function useEmployeeMutations() {
  const client = useQueryClient()
  const { scope, canUpdateUI } = useSessionLifecycle()
  const [busy, setBusy] = useState(false)

  async function refreshEmployees() {
    const filters = { queryKey: queryKeys.employees.searchRoot }
    await client.cancelQueries(filters)
    if (!scope.isActive()) return

    // Discard stale capabilities and page data rather than merging partial responses.
    await client.resetQueries(filters)
    if (!scope.isActive()) return

    await client.invalidateQueries({ queryKey: queryKeys.groups.all })
  }

  async function execute(
    operation: (signal: AbortSignal) => Promise<unknown>,
  ): Promise<EmployeeMutationOutcome> {
    if (!canUpdateUI()) return 'inactive'
    const token = Symbol('employee-mutation')
    if (!locks.acquire(client, token)) return 'busy'
    setBusy(true)

    try {
      try {
        await scope.run(operation)
      } finally {
        // A transport failure can occur after a server commit. Refresh even on error.
        if (scope.isActive()) await refreshEmployees()
      }
      return canUpdateUI() ? 'saved' : 'inactive'
    } catch (error) {
      if (!canUpdateUI()) return 'inactive'
      throw error
    } finally {
      locks.release(client, token)
      if (canUpdateUI()) setBusy(false)
    }
  }

  return {
    busy,
    canUpdateUI,
    update: (id: number, payload: EmployeeUpdate) =>
      execute(signal => updateEmployee(id, payload, signal)),
    // Do not store plaintext password variables in the TanStack MutationCache.
    resetPassword: (id: number, payload: EmployeePasswordReset) =>
      execute(signal => resetEmployeePassword(id, payload, signal)),
    setGroups: (id: number, payload: EmployeeGroupChanges) =>
      execute(signal => updateEmployeeGroups(id, payload, signal)),
    setViewerRole: (id: number, enabled: boolean) =>
      execute(signal => updateEmployeeViewerRole(id, enabled, signal)),
  }
}
