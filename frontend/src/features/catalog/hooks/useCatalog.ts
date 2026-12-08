import { useCallback } from 'react'

import {
  useQueries,
  useQueryClient,
} from '@tanstack/react-query'

import type {
  CatalogItem,
  MenuCategory,
} from '@/api/types'

import { queryKeys } from '@/app/queryKeys'
import { getApiMessage } from '@/utils/errors'

import { catalogQueries } from '@/features/catalog/queries'
import type { FoodItem } from '@/features/catalog/types'

const EMPTY_FOODS: FoodItem[] = []
const EMPTY_ITEMS: CatalogItem[] = []
const EMPTY_CATEGORIES: MenuCategory[] = []

export function useCatalog() {
  const queryClient = useQueryClient()

  const [
    foods,
    sides,
    drinks,
    categories,
  ] = useQueries({
    queries: [
      catalogQueries.foods(),
      catalogQueries.sides(),
      catalogQueries.drinks(),
      catalogQueries.categories(),
    ],
  })

  const refreshAll = useCallback(async () => {
    await queryClient.refetchQueries(
      {
        queryKey: queryKeys.catalog.all,
        type: 'active',
      },
      {
        cancelRefetch: false,
      },
    )
  }, [queryClient])

  const queries = [
    foods,
    sides,
    drinks,
    categories,
  ]

  const failedQuery = queries.find(
    (query) => query.isError,
  )

  return {
    foods: foods.data ?? EMPTY_FOODS,
    sides: sides.data ?? EMPTY_ITEMS,
    drinks: drinks.data ?? EMPTY_ITEMS,
    categories: categories.data ?? EMPTY_CATEGORIES,

    loading: queries.some(
      (query) => query.isPending,
    ),

    refreshing: queries.some(
      (query) => query.isFetching,
    ),

    error: failedQuery
      ? getApiMessage(failedQuery.error)
      : '',

    refreshAll,
  }
}
