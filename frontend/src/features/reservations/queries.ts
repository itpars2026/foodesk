import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api/client'
import type {
  CatalogItem,
  MenuCategory,
  WeeklyMenu,
} from '../../api/types'
import { queryKeys } from '../../app/queryKeys'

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

export const reservationCatalogQueries = {
  sides: () =>
    queryOptions({
      queryKey: queryKeys.catalog.sides,
      queryFn: ({ signal }) =>
        api<CatalogItem[]>('/sides', { signal }),
      staleTime: 2 * 60 * 1000,
      refetchOnMount: 'always',
    }),

  drinks: () =>
    queryOptions({
      queryKey: queryKeys.catalog.drinks,
      queryFn: ({ signal }) =>
        api<CatalogItem[]>('/drinks', { signal }),
      staleTime: 2 * 60 * 1000,
      refetchOnMount: 'always',
    }),

  categories: () =>
    queryOptions({
      queryKey: queryKeys.catalog.categories,
      queryFn: ({ signal }) =>
        api<MenuCategory[]>('/menu-categories', { signal }),
      staleTime: 5 * 60 * 1000,
      refetchOnMount: 'always',
    }),
}
