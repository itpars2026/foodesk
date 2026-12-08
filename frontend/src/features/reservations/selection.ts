import type { CatalogQuantities } from '@/components/ui/CatalogMultiSelect'

export function initialQuantities(
  entries: { id: number; quantity: number }[] | undefined,
  legacyId: number | null | undefined,
  legacyQuantity: number | undefined,
): CatalogQuantities {
  if (entries !== undefined) {
    return Object.fromEntries(
      entries.map((entry) => [entry.id, entry.quantity]),
    )
  }

  if (legacyId != null && (legacyQuantity ?? 0) > 0) {
    return { [legacyId]: legacyQuantity ?? 1 }
  }

  return {}
}
