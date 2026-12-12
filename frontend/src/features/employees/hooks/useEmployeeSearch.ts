import { useInfiniteQuery } from '@tanstack/react-query'

import { queryKeys } from '@/app/queryKeys'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { getApiMessage } from '@/utils/errors'

import { employeePageCursor, searchEmployees } from '../api'
import type { EmployeeSearchResult } from '../api'

export const EMPLOYEE_SEARCH_DEBOUNCE_MS = 350
export const EMPLOYEE_SEARCH_MAX_LENGTH = 100

const EMPTY_RESULTS: EmployeeSearchResult[] = []

export function useEmployeeSearch(search: string, enabled: boolean) {
  const normalizedSearch = search.trim()
  const debouncedSearch = useDebouncedValue(
    normalizedSearch,
    EMPLOYEE_SEARCH_DEBOUNCE_MS,
  )
  const searchPending = normalizedSearch !== debouncedSearch
  const valid = normalizedSearch.length > 0 &&
    Array.from(normalizedSearch).length <= EMPLOYEE_SEARCH_MAX_LENGTH
  const active = enabled && valid && !searchPending

  // Switch keys immediately, even during debounce, so the old observer
  // releases its request and cannot publish results for the new text.
  const query = useInfiniteQuery({
    queryKey: queryKeys.employees.search(normalizedSearch),
    enabled: active,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const page = await searchEmployees(normalizedSearch, pageParam, signal)
      // Reject malformed pagination inside the query, not during rendering.
      employeePageCursor(page.next)
      return page
    },
    getNextPageParam: (lastPage, _pages, _lastParam, pageParams) => {
      const cursor = employeePageCursor(lastPage.next)
      return pageParams.includes(cursor) ? undefined : cursor
    },
    staleTime: 0,
    gcTime: 5 * 60 * 1000,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const results = active && !query.isError && query.data
    ? Array.from(new Map(query.data.pages.flatMap((page) => page.results)
        .map((employee) => [employee.id, employee])).values())
    : EMPTY_RESULTS

  const canLoadMore = active && !query.isFetching && !query.isError && query.hasNextPage

  return {
    results,
    searchPending: enabled && valid && searchPending,
    loading: active && query.isPending,
    refreshing: active && query.isFetching && !query.isPending,
    loadingMore: active && query.isFetchingNextPage,
    ready: active && query.isSuccess && !query.isFetching,
    hasNextPage: active && !query.isError && query.hasNextPage,
    error: active && query.isError ? getApiMessage(query.error) : '',
    invalidSearch: enabled && Array.from(normalizedSearch).length > EMPLOYEE_SEARCH_MAX_LENGTH,
    async loadMore() {
      if (canLoadMore) await query.fetchNextPage({ cancelRefetch: false })
    },
    async refresh() {
      if (active && !query.isFetching) await query.refetch({ cancelRefetch: false })
    },
  }
}
