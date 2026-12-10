import { queryOptions } from '@tanstack/react-query'

import { api } from '@/api/client'
import type {
  MonthlyReservationPricing,
  WeeklyMenu,
} from '@/api/types'
import { queryKeys } from '@/app/queryKeys'

export type WeeklyHoliday = {
  date: string
  description: string
}

export const reservationQueries = {
  weekly: (start: string) =>
    queryOptions({
      queryKey: queryKeys.reservations.weekly(start),
      queryFn: ({ signal }) =>
        api<WeeklyMenu[]>(
          `/reservations/weekly?start=${encodeURIComponent(start)}`,
          { signal },
        ),
      staleTime: 0,
    }),

  monthlyPricing: (year: number, month: number) =>
    queryOptions({
      queryKey: queryKeys.reservations.monthlyPricing(year, month),

      queryFn: ({ signal }) =>
        api<MonthlyReservationPricing>(
          `/reservations/monthly-pricing?year=${year}&month=${month}`,
          { signal },
        ),

      staleTime: 0,
    }),

  holidays: (start: string) =>
    queryOptions({
      queryKey: queryKeys.reservations.holidays(start),
      queryFn: ({ signal }) =>
        api<WeeklyHoliday[]>(
          `/reservations/weekly-holidays?start=${encodeURIComponent(start)}`,
          { signal },
        ),
      staleTime: 0,
    }),
}

export {
  catalogQueries as reservationCatalogQueries,
} from '@/features/catalog/queries'
