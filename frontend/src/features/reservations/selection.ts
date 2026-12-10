import type {
  CatalogItem,
  MonthlyCatalogPrice,
  MonthlyReservationPricing,
  WeeklyMenu,
} from '@/api/types'
import { jalaliMonthKey } from '@/utils/date'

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


export type MonthlyPricingByMonth = Readonly<
  Record<string, MonthlyReservationPricing>
>

export function pricingForDate(
  date: string,
  monthlyPricing: MonthlyPricingByMonth,
): MonthlyReservationPricing | undefined {
  const key = jalaliMonthKey(date)
  const pricing = monthlyPricing[key]

  if (!pricing) {
    return undefined
  }

  const responseKey =
    `${pricing.jalali_year}-${String(pricing.jalali_month).padStart(2, '0')}`

  if (responseKey !== key) {
    return undefined
  }

  return pricing
}

export function isValidPrice(
  price: unknown,
): price is number {
  return (
    typeof price === 'number' &&
    Number.isSafeInteger(price) &&
    price >= 0
  )
}

export function validatedPriceMap(
  prices: MonthlyCatalogPrice[],
): Map<number, number> {
  const byId = new Map<number, number>()

  for (const item of prices) {
    if (
      !Number.isSafeInteger(item.id) ||
      item.id < 1 ||
      !isValidPrice(item.price) ||
      byId.has(item.id)
    ) {
      throw new Error('اطلاعات قیمت‌گذاری ماهانه معتبر نیست.')
    }

    byId.set(item.id, item.price)
  }

  return byId
}

export function pricedCatalog(
  catalog: CatalogItem[],
  prices: MonthlyCatalogPrice[],
): CatalogItem[] {
  const byId = validatedPriceMap(prices)

  return catalog.flatMap(item => {
    const price = byId.get(item.id)

    if (price === undefined) {
      return []
    }

    return [{ ...item, price }]
  })
}

export function catalogForDate(
  date: string,
  monthlyPricing: MonthlyPricingByMonth,
  sides: CatalogItem[],
  drinks: CatalogItem[],
) {
  const pricing = pricingForDate(date, monthlyPricing)

  if (!pricing || pricing.pricing_status !== 'ready') {
    return {
      sides: [],
      drinks: [],
    }
  }

  return {
    sides: pricedCatalog(sides, pricing.sides),
    drinks: pricedCatalog(drinks, pricing.drinks),
  }
}


export function menuPricingMessage(
  menu: WeeklyMenu,
): string {
  switch (menu.pricing_status) {
    case 'period_missing':
      return 'دوره قیمت‌گذاری تعریف نشده'

    case 'period_unlocked':
      return 'قیمت‌ها نهایی نشده‌اند'

    case 'price_missing':
      return 'قیمت غذا تعیین نشده'

    case 'ready':
      return isValidPrice(menu.food_price)
        ? ''
        : 'قیمت غذا تعیین نشده'

    default:
      return 'وضعیت قیمت‌گذاری نامعتبر است'
  }
}
