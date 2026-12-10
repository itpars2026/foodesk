import { queryOptions } from '@tanstack/react-query'

import { api } from '@/api/client'

import type {
  CatalogItem,
  MenuCategory,
} from '@/api/types'

import { queryKeys } from '@/app/queryKeys'
import type {
  FoodItem,
  PricingPeriod,
  PricingPeriodDetail,
} from './types'

export const catalogQueries = {
  foods: () =>
    queryOptions({
      queryKey: queryKeys.catalog.foods,

      queryFn: ({ signal }) =>
        api<FoodItem[]>('/foods', { signal }),

      staleTime: 2 * 60 * 1000,
      gcTime: 5 * 60 * 1000,

      retry: false,

      refetchOnMount: 'always',
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),

  sides: () =>
    queryOptions({
      queryKey: queryKeys.catalog.sides,

      queryFn: ({ signal }) =>
        api<CatalogItem[]>('/sides', { signal }),

      staleTime: 2 * 60 * 1000,
      gcTime: 5 * 60 * 1000,

      retry: false,

      refetchOnMount: 'always',
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),

  drinks: () =>
    queryOptions({
      queryKey: queryKeys.catalog.drinks,

      queryFn: ({ signal }) =>
        api<CatalogItem[]>('/drinks', { signal }),

      staleTime: 2 * 60 * 1000,
      gcTime: 5 * 60 * 1000,

      retry: false,

      refetchOnMount: 'always',
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),

  managedCategories: () =>
    queryOptions({
      queryKey: [
        ...queryKeys.catalog.categories,
        'management',
      ] as const,

      queryFn: ({ signal }) =>
        api<MenuCategory[]>(
          '/menu-categories?include_inactive=true',
          { signal },
        ),

      staleTime: 0,
      retry: false,
      refetchOnMount: 'always',
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),

  categories: () =>
    queryOptions({
      queryKey: queryKeys.catalog.categories,

      queryFn: ({ signal }) =>
        api<MenuCategory[]>(
          '/menu-categories',
          { signal },
        ),

      staleTime: 5 * 60 * 1000,
      gcTime: 5 * 60 * 1000,

      retry: false,

      refetchOnMount: 'always',
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),
}



export const monthlyPricingQueries = {
  list: () =>
    queryOptions({
      queryKey: queryKeys.monthlyPricing.list,

      queryFn: ({ signal }) =>
        api<PricingPeriod[]>('/monthly-pricing', {
          signal,
        }),

      staleTime: 0,
      retry: false,
    }),

  detail: (id: number) =>
    queryOptions({
      queryKey: queryKeys.monthlyPricing.detail(id),

      queryFn: ({ signal }) =>
        api<PricingPeriodDetail>(
          `/monthly-pricing/${id}`,
          { signal },
        ),

      enabled: Number.isSafeInteger(id) && id > 0,
      staleTime: 0,
      retry: false,
    }),
}
