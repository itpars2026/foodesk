import type {
  CatalogItem,
  WeeklyMenu,
} from '../../api/types'

type Quantities = Record<number, number>

export function selectedCatalogPricesMatch(
  previous: CatalogItem[],
  latest: CatalogItem[],
  quantities: Quantities,
): boolean {
  return Object.entries(quantities)
    .filter(([, quantity]) => quantity > 0)
    .every(([id]) => {
      const before = previous.find(
        (item) => item.id === Number(id),
      )

      const after = latest.find(
        (item) => item.id === Number(id),
      )

      return (
        before !== undefined &&
        after !== undefined &&
        before.price === after.price
      )
    })
}

export function selectedMenuPricesMatch(
  previous: WeeklyMenu[],
  latest: WeeklyMenu[],
): boolean {
  return previous.every((before) => {
    const after = latest.find(
      (item) => item.id === before.id,
    )

    return (
      after !== undefined &&
      after.date === before.date &&
      after.can_reserve &&
      !after.is_holiday &&
      before.food_price === after.food_price &&
      before.food_name === after.food_name &&
      before.reservation?.id === after.reservation?.id &&
      before.reservation?.status === after.reservation?.status
    )
  })
}
