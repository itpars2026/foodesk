import type {
  MonthlyCatalogPrice,
  WeeklyMenu,
} from '@/api/types'

import { isValidPrice } from './selection'

type Quantities = Record<number, number>

export function selectedCatalogPricesMatch(
  previous: MonthlyCatalogPrice[],
  latest: MonthlyCatalogPrice[],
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
        isValidPrice(before.price) &&
        isValidPrice(after.price) &&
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
      before.pricing_status === 'ready' &&
      after.pricing_status === 'ready' &&
      after.can_reserve &&
      !after.is_holiday &&
      isValidPrice(before.food_price) &&
      isValidPrice(after.food_price) &&
      before.food_price === after.food_price &&
      before.food_name === after.food_name &&
      before.reservation?.id === after.reservation?.id &&
      before.reservation?.status === after.reservation?.status
    )
  })
}
