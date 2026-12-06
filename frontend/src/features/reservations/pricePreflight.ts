import { api } from '../../api/client'

import type {
  CatalogItem,
  WeeklyMenu,
} from '../../api/types'

export async function fetchReservationPrices(
  start: string,
  signal: AbortSignal,
) {
  const [menus, sides, drinks] = await Promise.all([
    api<WeeklyMenu[]>(
      `/reservations/weekly?start=${encodeURIComponent(start)}`,
      { signal },
    ),

    api<CatalogItem[]>('/sides', { signal }),

    api<CatalogItem[]>('/drinks', { signal }),
  ])

  return {
    menus,
    sides,
    drinks,
  }
}
