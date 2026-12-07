import {
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import { api } from '../../api/client'

import type { CatalogItem } from '../../api/types'

import { queryKeys } from '../../app/queryKeys'

import {
  useSessionMutationScope,
} from '../../app/sessionMutationScope'

import {
  invalidateCatalogCreation,
  invalidateCatalogUpdate,
  invalidateMenuCreation,
} from './invalidation'

import type {
  FoodItem,
  CatalogCreateInput,
  CatalogUpdateInput,
  MenuCreateInput,
  MenuCreateResponse,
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

  return {
    create,
    update,
    createMenu,
  }
}
