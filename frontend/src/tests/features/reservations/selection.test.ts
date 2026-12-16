// @vitest-environment node

import { describe, expect, it } from 'vitest'

import {
  initialQuantities,
  catalogForDate,
  pricedCatalog,
  pricingForDate,
  validatedPriceMap,
} from '@/features/reservations/selection'
import type {
  CatalogItem,
  MonthlyReservationPricing,
} from '@/api/types'
import {
  getJalaliYearMonth,
  jalaliMonthKey,
} from '@/utils/date'

describe('Reservation initial selections', () => {
  it('preserves all current selected quantities', () => {
    expect(
      initialQuantities(
        [
          { id: 10, quantity: 2 },
          { id: 20, quantity: 3 },
        ],
        99,
        1,
      ),
    ).toEqual({
      10: 2,
      20: 3,
    })

    expect(initialQuantities([], 99, 2)).toEqual({})

    console.info('SELECTION_CURRENT_ITEMS=SUCCESS')
  })

  it('supports historical legacy selections', () => {
    expect(
      initialQuantities(undefined, 10, 3),
    ).toEqual({
      10: 3,
    })

    console.info('SELECTION_LEGACY_ITEMS=SUCCESS')
  })

  it('handles missing or zero legacy selections', () => {
    expect(
      initialQuantities(undefined, null, 2),
    ).toEqual({})

    expect(
      initialQuantities(undefined, 10, 0),
    ).toEqual({})

    expect(
      initialQuantities(undefined, 10, undefined),
    ).toEqual({})

    console.info('SELECTION_EMPTY_ITEMS=SUCCESS')
  })
})


describe('Jalali pricing periods', () => {
  it.each([
    ['2026-11-22', 1405, 9],
    ['2026-12-21', 1405, 9],
    ['2026-12-22', 1405, 10],
    ['2027-01-20', 1405, 10],
    ['2027-01-21', 1405, 11],
  ])('resolves %s to the correct period', (date, year, month) => {
    expect(getJalaliYearMonth(date)).toEqual({ year, month })
  })

  it.each([
    '',
    'invalid',
    '2026-02-30',
    '2026-13-01',
    '2026-1-01',
  ])('rejects invalid ISO date %s', (date) => {
    expect(() => getJalaliYearMonth(date)).toThrow()
  })

  it('uses zero-padded month keys', () => {
    expect(jalaliMonthKey('2026-12-21')).toBe('1405-09')
    expect(jalaliMonthKey('2026-12-22')).toBe('1405-10')
  })
})

const catalog: CatalogItem[] = [
  {
    id: 11,
    name: 'Salad',
    price: 999999,
    image: null,
    image_data: { url: '/salad.webp', alt: 'Salad' },
  },
  {
    id: 12,
    name: 'Yogurt',
    price: 888888,
    image: null,
    image_data: { url: '/yogurt.webp', alt: 'Yogurt' },
  },
]

const azar: MonthlyReservationPricing = {
  jalali_year: 1405,
  jalali_month: 9,
  pricing_status: 'ready',
  sides: [{ id: 11, price: 20000 }],
  drinks: [],
}

const dey: MonthlyReservationPricing = {
  ...azar,
  jalali_month: 10,
  sides: [{ id: 11, price: 25000 }],
}

describe('Monthly catalog pricing', () => {
  it('uses different prices across a month boundary', () => {
    const periods = {
      '1405-09': azar,
      '1405-10': dey,
    }

    expect(catalogForDate(
      '2026-12-21', periods, catalog, [],
    ).sides[0].price).toBe(20000)

    expect(catalogForDate(
      '2026-12-22', periods, catalog, [],
    ).sides[0].price).toBe(25000)
  })

  it('never falls back to catalog base prices', () => {
    expect(pricedCatalog(catalog, [
      { id: 11, price: 0 },
    ])).toEqual([
      { ...catalog[0], price: 0 },
    ])

    expect(catalog[0].price).toBe(999999)
  })

  it('excludes products without monthly prices', () => {
    expect(pricedCatalog(catalog, [])).toEqual([])
  })

  it('rejects a response belonging to another month', () => {
    expect(pricingForDate(
      '2026-12-21',
      { '1405-09': dey },
    )).toBeUndefined()
  })

  it('rejects a response belonging to another year', () => {
    expect(pricingForDate(
      '2026-12-21',
      { '1405-09': { ...azar, jalali_year: 1404 } },
    )).toBeUndefined()
  })

  it.each([
    'period_missing',
    'period_unlocked',
  ] as const)('hides prices for status %s', (pricing_status) => {
    expect(catalogForDate(
      '2026-12-21',
      { '1405-09': { ...azar, pricing_status } },
      catalog,
      [],
    )).toEqual({
      sides: [],
      drinks: [],
    })
  })

  it('rejects duplicate product identifiers', () => {
    expect(() => validatedPriceMap([
      { id: 11, price: 20000 },
      { id: 11, price: 25000 },
    ])).toThrow()
  })

  it.each([0, -1, 1.5, NaN, Infinity])(
    'rejects invalid product identifier %s',
    (id) => {
      expect(() => validatedPriceMap([
        { id, price: 10000 },
      ])).toThrow()
    },
  )

  it.each([
    -1,
    1.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ])('rejects invalid monthly price %s', (price) => {
    expect(() => validatedPriceMap([
      { id: 11, price },
    ])).toThrow()
  })
})
