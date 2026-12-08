import type {
  Reservation,
  ReservationItem,
} from '@/api/types'

type HistoricalProduct = {
  name: string
  quantity: number
  unitPrice: number
  totalPrice: number
}

export function historicalProducts(
  item: ReservationItem,
  category: 'side' | 'drink',
): HistoricalProduct[] {
  const entries = category === 'side'
    ? item.side_items
    : item.drink_items

  // The new API returns arrays, including empty arrays.
  // Legacy fallback applies only when the arrays are absent.
  if (entries !== undefined && entries !== null) {
    return entries.map((entry) => ({
      name: category === 'side'
        ? 'side_name' in entry ? entry.side_name : ''
        : 'drink_name' in entry ? entry.drink_name : '',
      quantity: entry.quantity,
      unitPrice: entry.unit_price,
      totalPrice: entry.total_price,
    }))
  }

  const name = category === 'side' ? item.side_name : item.drink_name
  const quantity = category === 'side'
    ? item.side_quantity
    : item.drink_quantity
  const totalPrice = category === 'side'
    ? item.side_price
    : item.drink_price

  if (!name || quantity <= 0) return []

  return [{
    name,
    quantity,
    unitPrice: totalPrice / quantity,
    totalPrice,
  }]
}

export type MonthGroup = {
  key: number
  label: string
  reservations: Reservation[]
  foodCount: number
  foodAmount: number
  sideAmount: number
  drinkAmount: number
  totalAmount: number
}

const monthKeyFormatter = new Intl.DateTimeFormat(
  'en-US-u-ca-persian',
  { year: 'numeric', month: 'numeric' },
)

const monthLabelFormatter = new Intl.DateTimeFormat(
  'fa-IR-u-ca-persian',
  { year: 'numeric', month: 'long' },
)

function dateFromIso(value: string): Date {
  return new Date(`${value}T12:00:00`)
}

function monthInfo(date: string) {
  const value = dateFromIso(date)
  const parts = monthKeyFormatter.formatToParts(value)

  const year = Number(parts.find((part) => part.type === 'year')?.value)
  const month = Number(parts.find((part) => part.type === 'month')?.value)

  if (!Number.isInteger(year) || !Number.isInteger(month)) {
    throw new Error('Invalid Persian calendar date')
  }

  return {
    key: year * 100 + month,
    label: monthLabelFormatter.format(value),
  }
}

function productTotal(
  item: ReservationItem,
  category: 'side' | 'drink',
): number {
  const entries = category === 'side'
    ? item.side_items
    : item.drink_items

  if (entries != null) {
    return entries.reduce((sum, entry) => sum + entry.total_price, 0)
  }

  return category === 'side' ? item.side_price : item.drink_price
}

export function groupByPersianMonth(reservations: Reservation[]): MonthGroup[] {
  const groups = new Map<number, MonthGroup>()

  const sorted = [...reservations].sort(
    (a, b) =>
      b.menu_date.localeCompare(a.menu_date) ||
      b.id - a.id,
  )

  for (const reservation of sorted) {
    const { key, label } = monthInfo(reservation.menu_date)

    let group = groups.get(key)

    if (!group) {
      group = {
        key,
        label,
        reservations: [],
        foodCount: 0,
        foodAmount: 0,
        sideAmount: 0,
        drinkAmount: 0,
        totalAmount: 0,
      }
      groups.set(key, group)
    }

    group.reservations.push(reservation)

    const item = reservation.current_item

    if (
      reservation.status !== 'res' ||
      !item ||
      item.is_cancelled
    ) {
      continue
    }

    group.foodCount += item.food_quantity
    group.foodAmount += item.food_price * item.food_quantity
    group.sideAmount += productTotal(item, 'side')
    group.drinkAmount += productTotal(item, 'drink')
    group.totalAmount += reservation.total_price
  }

  return Array.from(groups.values()).sort((a, b) => b.key - a.key)
}
