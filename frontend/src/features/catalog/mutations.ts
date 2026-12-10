import {
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import { api } from '@/api/client'

import type { CatalogItem, MenuCategory } from '@/api/types'

import { queryKeys } from '@/app/queryKeys'

import {
  useSessionMutationScope,
} from '@/app/sessionMutationScope'

import {
  invalidateCatalogCreation,
  invalidateCatalogUpdate,
  invalidateMenuCreation,
  invalidateMonthlyWorkbookImport,
  invalidateMonthlyPricing,
  invalidateMenuCategories,
} from './invalidation'

import type {
  FoodItem,
  CatalogCreateInput,
  CatalogUpdateInput,
  MenuCreateInput,
  MenuCreateResponse,
  MonthlyWorkbookPreview,
  MonthlyWorkbookResult,
  MonthlyWorkbookImportInput,
  PricingPeriodCreateInput,
  PricingPeriodUpdateInput,
  PricingPeriodActionInput,
  PricingOperationResult,
  MenuCategoryInput,
  MenuCategoryUpdateInput,
} from './types'

export const catalogMutationKeys = {
  all: [
    ...queryKeys.catalog.all,
    'mutations',
  ] as const,

  create: [
    ...queryKeys.catalog.all,
    'mutations',
    'create',
  ] as const,

  update: [
    ...queryKeys.catalog.all,
    'mutations',
    'update',
  ] as const,

  createPricingPeriod: [
    ...queryKeys.catalog.all,
    'mutations',
    'create-pricing-period',
  ] as const,

  updateMonthlyPrices: [
    ...queryKeys.catalog.all,
    'mutations',
    'update-monthly-prices',
  ] as const,

  pricingPeriodAction: [
    ...queryKeys.catalog.all,
    'mutations',
    'pricing-period-action',
  ] as const,

  importPreview: [
    ...queryKeys.catalog.all,
    'mutations',
    'import-preview',
  ] as const,

  importWorkbook: [
    ...queryKeys.catalog.all,
    'mutations',
    'import-workbook',
  ] as const,

  createCategory: [
    ...queryKeys.catalog.all,
    'mutations',
    'create-category',
  ] as const,

  updateCategory: [
    ...queryKeys.catalog.all,
    'mutations',
    'update-category',
  ] as const,

  createMenu: [
    ...queryKeys.catalog.all,
    'mutations',
    'create-menu',
  ] as const,
}

export function useCatalogMutations() {
  const client = useQueryClient()
  const scope = useSessionMutationScope()

  const create = useMutation({
    mutationKey: catalogMutationKeys.create,

    mutationFn: (input: CatalogCreateInput) =>
      scope.run((signal) =>
        api<FoodItem | CatalogItem>(
          `/${input.kind}`,
          {
            method: 'POST',
            body: input.body,
            signal,
          },
        ),
      ),

    onSuccess: async (_, input) => {
      if (!scope.isActive()) return

      await invalidateCatalogCreation(
        client,
        input.kind,
      )
    },

    retry: false,
    networkMode: 'always',
  })

  const update = useMutation({
    mutationKey: catalogMutationKeys.update,

    mutationFn: (input: CatalogUpdateInput) =>
      scope.run((signal) =>
        api<FoodItem | CatalogItem>(
          `/${input.kind}/${input.id}`,
          {
            method: 'PATCH',
            body: input.body,
            signal,
          },
        ),
      ),

    onSuccess: async (_, input) => {
      if (!scope.isActive()) return

      await invalidateCatalogUpdate(
        client,
        input.kind,
      )
    },

    retry: false,
    networkMode: 'always',
  })

  const createCategory = useMutation({
    mutationKey: catalogMutationKeys.createCategory,

    mutationFn: (input: MenuCategoryInput) =>
      scope.run((signal) =>
        api<MenuCategory>('/menu-categories', {
          method: 'POST',
          body: JSON.stringify(input),
          signal,
        }),
      ),

    onSuccess: async () => {
      if (!scope.isActive()) return

      await invalidateMenuCategories(client)
    },

    retry: false,
    networkMode: 'always',
  })

  const updateCategory = useMutation({
    mutationKey: catalogMutationKeys.updateCategory,

    mutationFn: (input: MenuCategoryUpdateInput) =>
      scope.run((signal) =>
        api<MenuCategory>(
          `/menu-categories/${input.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify(input.body),
            signal,
          },
        ),
      ),

    onSuccess: async () => {
      if (!scope.isActive()) return

      await invalidateMenuCategories(client)
    },

    retry: false,
    networkMode: 'always',
  })

  const createMenu = useMutation({
    mutationKey: catalogMutationKeys.createMenu,

    mutationFn: (input: MenuCreateInput) =>
      scope.run((signal) =>
        api<MenuCreateResponse>(
          '/menus',
          {
            method: 'POST',
            body: JSON.stringify(input),
            signal,
          },
        ),
      ),

    onSuccess: async () => {
      if (!scope.isActive()) return

      await invalidateMenuCreation(client)
    },

    retry: false,
    networkMode: 'always',
  })

  const importPreview = useMutation({
    mutationKey: catalogMutationKeys.importPreview,

    mutationFn: (file: File) =>
      scope.run((signal) => {
        const body = new FormData()
        body.append('file', file)

        return api<MonthlyWorkbookPreview>(
          '/monthly-pricing/import-preview',
          {
            method: 'POST',
            body,
            signal,
          },
        )
      }),

    retry: false,
    networkMode: 'always',
  })

  const importWorkbook = useMutation({
    mutationKey: catalogMutationKeys.importWorkbook,

    mutationFn: (input: MonthlyWorkbookImportInput) =>
      scope.run((signal) => {
        const body = new FormData()

        body.append('file', input.file)
        body.append('sha256', input.sha256)
        body.append('preview_token', input.preview_token)

        return api<MonthlyWorkbookResult>(
          '/monthly-pricing/import',
          {
            method: 'POST',
            body,
            signal,
          },
        )
      }),

    onSuccess: async () => {
      if (!scope.isActive()) return

      await invalidateMonthlyWorkbookImport(client)
    },

    retry: false,
    networkMode: 'always',
  })

  const createPricingPeriod = useMutation({
    mutationKey: catalogMutationKeys.createPricingPeriod,

    mutationFn: (input: PricingPeriodCreateInput) =>
      scope.run((signal) =>
        api<PricingOperationResult>(
          '/monthly-pricing',
          {
            method: 'POST',
            body: JSON.stringify(input),
            signal,
          },
        ),
      ),

    onSuccess: async () => {
      if (!scope.isActive()) return

      await invalidateMonthlyPricing(client)
    },

    retry: false,
    networkMode: 'always',
  })

  const updateMonthlyPrices = useMutation({
    mutationKey: catalogMutationKeys.updateMonthlyPrices,

    mutationFn: (input: {
      periodId: number
      prices: PricingPeriodUpdateInput
    }) =>
      scope.run((signal) =>
        api<PricingOperationResult>(
          `/monthly-pricing/${input.periodId}/prices`,
          {
            method: 'PATCH',
            body: JSON.stringify(input.prices),
            signal,
          },
        ),
      ),

    onSuccess: async () => {
      if (!scope.isActive()) return

      await invalidateMonthlyPricing(client)
    },

    retry: false,
    networkMode: 'always',
  })

  const pricingPeriodAction = useMutation({
    mutationKey: catalogMutationKeys.pricingPeriodAction,

    mutationFn: (input: PricingPeriodActionInput) =>
      scope.run((signal) =>
        api<PricingOperationResult>(
          `/monthly-pricing/${input.periodId}/${input.action}`,
          {
            method: 'POST',
            body: input.action === 'unlock'
              ? JSON.stringify({ reason: input.reason })
              : undefined,
            signal,
          },
        ),
      ),

    onSuccess: async () => {
      if (!scope.isActive()) return

      await invalidateMonthlyPricing(client)
    },

    retry: false,
    networkMode: 'always',
  })

  return {
    create,
    update,
    createMenu,
    createCategory,
    updateCategory,
    importPreview,
    importWorkbook,
    createPricingPeriod,
    updateMonthlyPrices,
    pricingPeriodAction,
  }
}
