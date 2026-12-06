import type {
  QueryClient,
  QueryKey,
} from '@tanstack/react-query'

export async function invalidateFresh(
  client: QueryClient,
  queryKey: QueryKey,
  exact = false,
): Promise<void> {
  const filters = {
    queryKey,
    exact,
  }

  await client.cancelQueries(filters)

  await client.invalidateQueries({
    ...filters,
    refetchType: 'active',
  })
}
