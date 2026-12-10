import { api } from '@/api/client'

import type {
  MonthlyReservationPricing,
  WeeklyMenu,
} from '@/api/types'

import { getJalaliYearMonth } from '@/utils/date'
import { validatedPriceMap } from './selection'

export async function fetchReservationPrices(
  start: string,
  menuDate: string,
  signal: AbortSignal,
) {
  const { year, month } = getJalaliYearMonth(menuDate)

  const [menus, pricing] = await Promise.all([
    api<WeeklyMenu[]>(
      `/reservations/weekly?start=${encodeURIComponent(start)}`,
      { signal },
    ),

    api<MonthlyReservationPricing>(
      `/reservations/monthly-pricing?year=${year}&month=${month}`,
      { signal },
    ),
  ])

  if (
    pricing.jalali_year !== year ||
    pricing.jalali_month !== month ||
    pricing.pricing_status !== 'ready'
  ) {
    throw new Error('قیمت‌های ماهانه هنوز آماده نیستند.')
  }

  validatedPriceMap(pricing.sides)
  validatedPriceMap(pricing.drinks)

  return {
    menus,
    sides: pricing.sides,
    drinks: pricing.drinks,
  }
}
