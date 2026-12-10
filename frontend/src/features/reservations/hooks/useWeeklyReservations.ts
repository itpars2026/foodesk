import { useCallback, useMemo } from 'react'
import {
  useQueries,
  useQueryClient,
} from '@tanstack/react-query'

import type {
  CatalogItem,
  MenuCategory,
  MonthlyReservationPricing,
  WeeklyMenu,
} from '@/api/types'
import { queryKeys } from '@/app/queryKeys'
import { getApiMessage } from '@/utils/errors'
import {
  getJalaliYearMonth,
  jalaliMonthKey,
} from '@/utils/date'

import type {
  MonthlyPricingByMonth,
} from '@/features/reservations/selection'

import { reservationQueries } from '@/features/reservations/queries'
import { catalogQueries } from '@/features/catalog/queries'
import type { WeeklyHoliday } from '@/features/reservations/queries'

const EMPTY_MENUS: WeeklyMenu[] = []
const EMPTY_HOLIDAYS: WeeklyHoliday[] = []
const EMPTY_CATEGORIES: MenuCategory[] = []
const EMPTY_CATALOG: CatalogItem[] = []

function getWeekPricingMonths(start: string) {
  const end = new Date(`${start}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() + 5)

  const endIso = end.toISOString().slice(0, 10)

  const dates = [start, endIso]

  return Array.from(
    new Map(
      dates.map(date => [
        jalaliMonthKey(date),
        getJalaliYearMonth(date),
      ]),
    ).entries(),
  ).map(([key, period]) => ({
    key,
    ...period,
  }))
}

export function useWeeklyReservations(start: string) {
  const queryClient = useQueryClient()

  const pricingMonths = useMemo(
    () => getWeekPricingMonths(start),
    [start],
  )

  const pricingQueries = useQueries({
    queries: pricingMonths.map(({ year, month }) =>
      reservationQueries.monthlyPricing(year, month),
    ),
  })

  const monthlyPricing: MonthlyPricingByMonth =
    Object.fromEntries(
      pricingMonths.flatMap(({ key, year, month }, index) => {
        const query = pricingQueries[index]

        const pricing: MonthlyReservationPricing | undefined =
          query?.data

        if (
          !pricing ||
          query.isError ||
          pricing.jalali_year !== year ||
          pricing.jalali_month !== month
        ) {
          return []
        }

        return [[key, pricing] as const]
      }),
    )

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
      catalogQueries.sides(),
      catalogQueries.drinks(),
      catalogQueries.categories(),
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
        queryKey: queryKeys.catalog.sides,
        exact: true,
        type: 'active',
      }),

      queryClient.refetchQueries({
        queryKey: queryKeys.catalog.drinks,
        exact: true,
        type: 'active',
      }),

      ...pricingMonths.map(({ year, month }) =>
        queryClient.refetchQueries({
          queryKey: queryKeys.reservations.monthlyPricing(
            year,
            month,
          ),
          exact: true,
          type: 'active',
        }),
      ),

      queryClient.refetchQueries({
        queryKey: queryKeys.catalog.categories,
        exact: true,
        type: 'active',
      }),
    ])
  }, [queryClient, start, pricingMonths])

  const queries = [
    menus,
    holidays,
    sides,
    drinks,
    categories,
  ]

  const loading =
    queries.some(
      (query) => query.isPending || query.isFetching,
    ) ||
    pricingQueries.some(
      (query) => query.isPending && query.isFetching,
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
    monthlyPricing,

    loading,
    error: failedQuery
      ? getApiMessage(failedQuery.error)
      : '',

    refreshAll,
  }
}
