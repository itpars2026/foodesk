import { useCallback } from 'react'
import {
  useQueries,
  useQueryClient,
} from '@tanstack/react-query'

import type {
  CatalogItem,
  MenuCategory,
  WeeklyMenu,
} from '../../api/types'
import { queryKeys } from '../../app/queryKeys'
import { getApiMessage } from '../../utils/errors'

import {
  reservationQueries,
  reservationCatalogQueries,
} from './queries'
import type { WeeklyHoliday } from './queries'

const EMPTY_MENUS: WeeklyMenu[] = []
const EMPTY_HOLIDAYS: WeeklyHoliday[] = []
const EMPTY_CATEGORIES: MenuCategory[] = []
const EMPTY_CATALOG: CatalogItem[] = []

export function useWeeklyReservations(start: string) {
  const queryClient = useQueryClient()

  const [
    menus,
    holidays,
    sides,
    drinks,
    categories,
  ] = useQueries({
    queries: [
      reservationQueries.weekly(start),
      reservationQueries.holidays(start),
      reservationCatalogQueries.sides(),
      reservationCatalogQueries.drinks(),
      reservationCatalogQueries.categories(),
    ],
  })

  const refreshAll = useCallback(async () => {
    await Promise.all([
      queryClient.refetchQueries({
        queryKey: queryKeys.reservations.weekly(start),
        exact: true,
        type: 'active',
      }),

      queryClient.refetchQueries({
        queryKey: queryKeys.reservations.holidays(start),
        exact: true,
        type: 'active',
      }),

      queryClient.refetchQueries({
        queryKey: queryKeys.catalog.all,
        type: 'active',
      }),
    ])
  }, [queryClient, start])

  const queries = [
    menus,
    holidays,
    sides,
    drinks,
    categories,
  ]

  const loading = queries.some(
    (query) => query.isPending || query.isFetching,
  )

  const failedQuery = queries.find(
    (query) => query.isError,
  )

  return {
    menus: menus.data ?? EMPTY_MENUS,
    holidays: holidays.data ?? EMPTY_HOLIDAYS,
    sides: sides.data ?? EMPTY_CATALOG,
    drinks: drinks.data ?? EMPTY_CATALOG,
    categories: categories.data ?? EMPTY_CATEGORIES,

    loading,
    error: failedQuery
      ? getApiMessage(failedQuery.error)
      : '',

    refreshAll,
  }
}
