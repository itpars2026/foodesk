import { describe, expect, it } from 'vitest'

import type {
  Reservation,
  ReservationItem,
} from '@/api/types'

import {
  historicalProducts,
  groupByPersianMonth,
} from '@/features/history/selectors'

const baseItem: ReservationItem = {
  id: 501,
  building: 8,
  building_number_snapshot: '08',
  side_items: [],
  drink_items: [],
  side: null,
  side_name: null,
  drink: null,
  drink_name: null,
  food_price: 100_000,
  side_price: 0,
  drink_price: 0,
  food_quantity: 2,
  side_quantity: 0,
  drink_quantity: 0,
  is_current: true,
  is_cancelled: false,
  total_price: 200_000,
  datetime_created: '2026-11-11T08:00:00Z',
  datetime_modified: '2026-11-11T08:00:00Z',
}

function makeItem(
  overrides: Partial<ReservationItem> = {},
): ReservationItem {
  return {
    ...baseItem,
    ...overrides,
  }
}

function makeReservation(
  overrides: Partial<Reservation> = {},
): Reservation {
  const item = makeItem()

  return {
    id: 301,
    menu: 101,
    menu_date: '2026-11-12',
    food_name: 'غذای آزمایشی',
    status: 'res',
    current_item: item,
    history: [item],
    total_price: item.total_price,
    ...overrides,
  }
}

describe('Historical reservation products', () => {
  it('preserves independent quantities and snapshot prices', () => {
    const item = makeItem({
      side_items: [
        {
          side: 11,
          side_name: 'سالاد',
          quantity: 3,
          unit_price: 20_000,
          total_price: 60_000,
        },
        {
          side: 12,
          side_name: 'ماست',
          quantity: 2,
          unit_price: 15_000,
          total_price: 30_000,
        },
      ],
      drink_items: [
        {
          drink: 21,
          drink_name: 'دوغ',
          quantity: 1,
          unit_price: 25_000,
          total_price: 25_000,
        },
      ],
    })

    expect(historicalProducts(item, 'side')).toEqual([
      {
        name: 'سالاد',
        quantity: 3,
        unitPrice: 20_000,
        totalPrice: 60_000,
      },
      {
        name: 'ماست',
        quantity: 2,
        unitPrice: 15_000,
        totalPrice: 30_000,
      },
    ])

    expect(historicalProducts(item, 'drink')).toEqual([
      {
        name: 'دوغ',
        quantity: 1,
        unitPrice: 25_000,
        totalPrice: 25_000,
      },
    ])

    console.info('HISTORY_SNAPSHOT_PRICES_PRESERVED=SUCCESS')
  })

  it('preserves legacy historical items when arrays are absent', () => {
    const item = {
      ...makeItem({
        side: 11,
        side_name: 'سالاد قدیمی',
        side_quantity: 3,
        side_price: 60_000,
        drink: 21,
        drink_name: 'دوغ قدیمی',
        drink_quantity: 2,
        drink_price: 50_000,
      }),
      side_items: undefined,
      drink_items: undefined,
    } as unknown as ReservationItem

    expect(historicalProducts(item, 'side')).toEqual([
      {
        name: 'سالاد قدیمی',
        quantity: 3,
        unitPrice: 20_000,
        totalPrice: 60_000,
      },
    ])

    expect(historicalProducts(item, 'drink')).toEqual([
      {
        name: 'دوغ قدیمی',
        quantity: 2,
        unitPrice: 25_000,
        totalPrice: 50_000,
      },
    ])

    console.info('HISTORY_LEGACY_PRODUCTS_PRESERVED=SUCCESS')
  })

  it('does not resurrect legacy extras when arrays are empty', () => {
    const item = makeItem({
      side_items: [],
      drink_items: [],
      side_name: 'سالاد قدیمی',
      side_quantity: 3,
      side_price: 60_000,
      drink_name: 'دوغ قدیمی',
      drink_quantity: 2,
      drink_price: 50_000,
    })

    expect(historicalProducts(item, 'side')).toEqual([])
    expect(historicalProducts(item, 'drink')).toEqual([])

    const [month] = groupByPersianMonth([
      makeReservation({
        current_item: item,
      }),
    ])

    expect(month.sideAmount).toBe(0)
    expect(month.drinkAmount).toBe(0)

    console.info('HISTORY_EMPTY_ARRAY_AUTHORITATIVE=SUCCESS')
  })
})

describe('Persian monthly financial aggregation', () => {
  it('aggregates independent food and extra quantities exactly', () => {
    const firstItem = makeItem({
      food_quantity: 2,
      food_price: 100_000,
      side_items: [
        {
          side: 11,
          side_name: 'سالاد',
          quantity: 3,
          unit_price: 20_000,
          total_price: 60_000,
        },
      ],
      total_price: 260_000,
    })

    const secondItem = makeItem({
      id: 502,
      food_quantity: 1,
      food_price: 135_000,
      drink_items: [
        {
          drink: 21,
          drink_name: 'دوغ',
          quantity: 1,
          unit_price: 25_000,
          total_price: 25_000,
        },
      ],
      total_price: 160_000,
    })

    const months = groupByPersianMonth([
      makeReservation({
        current_item: firstItem,
        history: [firstItem],
        total_price: 260_000,
      }),
      makeReservation({
        id: 302,
        menu: 102,
        current_item: secondItem,
        history: [secondItem],
        total_price: 160_000,
      }),
    ])

    expect(months).toHaveLength(1)

    expect(months[0]).toMatchObject({
      key: 140508,
      foodCount: 3,
      foodAmount: 335_000,
      sideAmount: 60_000,
      drinkAmount: 25_000,
      totalAmount: 420_000,
    })

    expect(months[0].reservations).toHaveLength(2)

    console.info('HISTORY_INDEPENDENT_MONTHLY_TOTAL=SUCCESS')
  })

  it('excludes cancelled and missing current items from totals', () => {
    const cancelled = makeItem({
      is_cancelled: true,
      food_quantity: 9,
      total_price: 900_000,
    })

    const [month] = groupByPersianMonth([
      makeReservation(),
      makeReservation({
        id: 302,
        status: 'can',
        total_price: 0,
      }),
      makeReservation({
        id: 303,
        current_item: cancelled,
        total_price: 900_000,
      }),
      makeReservation({
        id: 304,
        current_item: null,
        total_price: 100_000,
      }),
    ])

    expect(month.reservations).toHaveLength(4)

    expect(month).toMatchObject({
      foodCount: 2,
      foodAmount: 200_000,
      sideAmount: 0,
      drinkAmount: 0,
      totalAmount: 200_000,
    })

    console.info('HISTORY_CANCELLED_TOTALS_EXCLUDED=SUCCESS')
  })

  it('uses the server reservation total without recomputing it', () => {
    const [month] = groupByPersianMonth([
      makeReservation({
        total_price: 195_000,
      }),
    ])

    expect(month.foodAmount).toBe(200_000)
    expect(month.totalAmount).toBe(195_000)

    console.info('HISTORY_SERVER_TOTAL_AUTHORITATIVE=SUCCESS')
  })

  it('groups reservations across the Persian month boundary', () => {
    const months = groupByPersianMonth([
      makeReservation({
        id: 301,
        menu_date: '2026-11-21',
      }),
      makeReservation({
        id: 302,
        menu_date: '2026-11-22',
      }),
    ])

    expect(months.map(month => month.key)).toEqual([
      140509,
      140508,
    ])

    expect(
      months.map(month => month.totalAmount),
    ).toEqual([
      200_000,
      200_000,
    ])

    console.info('HISTORY_PERSIAN_MONTH_BOUNDARY=SUCCESS')
  })

  it('sorts dates and ids without mutating input reservations', () => {
    const input = [
      makeReservation({
        id: 301,
        menu_date: '2026-11-11',
      }),
      makeReservation({
        id: 302,
        menu_date: '2026-11-12',
      }),
      makeReservation({
        id: 303,
        menu_date: '2026-11-12',
      }),
    ]

    const original = JSON.stringify(input)

    const [month] = groupByPersianMonth(input)

    expect(
      month.reservations.map(item => item.id),
    ).toEqual([303, 302, 301])

    expect(JSON.stringify(input)).toBe(original)

    console.info('HISTORY_SORTING_IMMUTABLE=SUCCESS')
  })

  it('preserves cancelled-only months with zero spending', () => {
    const months = groupByPersianMonth([
      makeReservation({
        status: 'can',
        total_price: 0,
      }),
    ])

    expect(months).toHaveLength(1)
    expect(months[0].reservations).toHaveLength(1)

    expect(months[0]).toMatchObject({
      foodCount: 0,
      foodAmount: 0,
      sideAmount: 0,
      drinkAmount: 0,
      totalAmount: 0,
    })

    console.info('HISTORY_CANCELLED_MONTH_PRESERVED=SUCCESS')
  })

  it('returns no month groups for an empty history', () => {
    expect(groupByPersianMonth([])).toEqual([])
  })
})
