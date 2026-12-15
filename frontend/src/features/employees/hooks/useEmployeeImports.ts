import { useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/app/queryKeys'
import { useSessionMutationScope } from '@/app/sessionMutationScope'
import { ApiError } from '@/api/client'
import { isActiveEmployeeImport, listEmployeeImports } from '../api'

export const EMPLOYEE_IMPORT_POLL_MS = 3000

export function useEmployeeImportPage(userId: number, page: number, enabled: boolean) {
  const scope = useSessionMutationScope()
  return useQuery({
    queryKey: queryKeys.employees.imports(userId, page),
    enabled: enabled && scope.isActive(),
    queryFn: ({ signal }) => scope.run(sessionSignal =>
      listEmployeeImports(page, AbortSignal.any([signal, sessionSignal])),
    ),
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: query => {
      if (page !== 1 || !scope.isActive()) return false
      const error = query.state.error
      if (error instanceof ApiError && [401, 403].includes(error.status)) return false
      return query.state.data?.results.some(isActiveEmployeeImport) ? EMPLOYEE_IMPORT_POLL_MS : false
    },
    refetchIntervalInBackground: false,
  })
}

// Remains mounted on ProfilePage after the import tab has been opened.
export function useEmployeeImports(userId: number, enabled: boolean) {
  const client = useQueryClient()
  const scope = useSessionMutationScope()
  const query = useEmployeeImportPage(userId, 1, enabled)
  const lastCompleted = useRef<string | null>(null)
  const completedId = query.data?.results.find(job => job.status === 'completed')?.id

  useEffect(() => {
    if (!enabled || !completedId || !scope.isActive() || query.isError) return
    const key = `${userId}:${completedId}`
    if (lastCompleted.current === key) return
    lastCompleted.current = key

    async function refreshEmployees() {
      const filters = { queryKey: queryKeys.employees.searchRoot }
      await client.cancelQueries(filters)
      if (!scope.isActive()) return
      await Promise.all([
        client.resetQueries(filters),
        client.invalidateQueries({ queryKey: queryKeys.groups.all }),
        client.invalidateQueries({ queryKey: queryKeys.profile.options, exact: true }),
        client.invalidateQueries({ queryKey: queryKeys.profile.details, exact: true }),
      ])
    }

    void refreshEmployees()
  }, [client, completedId, enabled, query.isError, scope, userId])

  return query
}
