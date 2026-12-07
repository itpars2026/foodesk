import type { QueryClient } from '@tanstack/react-query'

import { queryKeys } from '../../app/queryKeys'
import { invalidateFresh } from '../../app/queryInvalidation'

import type { CatalogKind } from './types'

export async function invalidateCatalogCreation(
  client: QueryClient,
  kind: CatalogKind,
): Promise<void> {
  await invalidateFresh(
    client,
    queryKeys.catalog[kind],
    true,
  )
}

export async function invalidateCatalogUpdate(
  client: QueryClient,
  kind: CatalogKind,
): Promise<void> {
  await Promise.all([
    invalidateFresh(
      client,
      queryKeys.catalog[kind],
      true,
    ),

    invalidateFresh(
      client,
      queryKeys.reservations.weeklyRoot,
    ),

    invalidateFresh(
      client,
      queryKeys.reservations.history,
    ),
  ])
}

export async function invalidateMenuCreation(
  client: QueryClient,
): Promise<void> {
  await invalidateFresh(
    client,
    queryKeys.reservations.weeklyRoot,
  )
}
