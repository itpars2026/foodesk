// @vitest-environment node

import { describe, expect, it } from 'vitest'

import type {
  CatalogItem,
  WeeklyMenu,
} from '@/api/types'

import {
  buildReservationBatch,
  buildReservationItem,
  calculateOrderTotal,
  emptyReservationDraft,
} from '@/features/reservations/orderDraft'

const menus = [
  { id: 1, food_price: 100000, pricing_status: 'ready' },
  { id: 2, food_price: 150000, pricing_status: 'ready' },
] as WeeklyMenu[]

const sides = [
  { id: 10, price: 20000 },
] as CatalogItem[]

const drinks = [
  { id: 20, price: 10000 },
] as CatalogItem[]

const drafts = {
  1: {
    foodQuantity: 2,
    sideQuantities: { 10: 3 },
    drinkQuantities: { 20: 1 },
  },
  2: emptyReservationDraft(),
}

describe('Independent reservation quantities', () => {
  it('preserves independent quantities for each food', () => {
    const payload = buildReservationBatch(
      menus, drafts, 21,
    )

    expect(
      payload.reservations.map(row => row.food_quantity),
    ).toEqual([2, 1])

    console.info('FOOD_QUANTITY_INDEPENDENCE=SUCCESS')
  })

  it('does not duplicate sides or drinks across menus', () => {
    expect(
      buildReservationBatch(menus, drafts, 21),
    ).toEqual({
      reservations: [
        {
          menu: 1,
          building: 21,
          food_quantity: 2,
          sides: [{ side: 10, quantity: 3 }],
          drinks: [{ drink: 20, quantity: 1 }],
        },
        {
          menu: 2,
          building: 21,
          food_quantity: 1,
          sides: [],
          drinks: [],
        },
      ],
    })

    console.info('EXTRAS_NOT_DUPLICATED=SUCCESS')
  })

  it('calculates the exact independent total', () => {
    expect(
      calculateOrderTotal(menus, drafts, sides, drinks),
    ).toEqual({
      foodSubtotal: 350000,
      sideSubtotal: 60000,
      drinkSubtotal: 10000,
      total: 420000,
    })

    console.info('INDEPENDENT_ORDER_TOTAL=SUCCESS')
  })

  it('sums extras explicitly allocated to separate menus', () => {
    const allocated = {
      ...drafts,
      1: {
        ...drafts[1],
        sideQuantities: { 10: 2 },
      },
      2: {
        ...drafts[2],
        sideQuantities: { 10: 1 },
      },
    }

    expect(
      calculateOrderTotal(menus, allocated, sides, drinks)
        .sideSubtotal,
    ).toBe(60000)

    console.info('EXPLICIT_EXTRA_ALLOCATION=SUCCESS')
  })

  it('excludes deselected meals and their extras', () => {
    expect(
      calculateOrderTotal(
        [menus[1]], drafts, sides, drinks,
      ),
    ).toEqual({
      foodSubtotal: 150000,
      sideSubtotal: 0,
      drinkSubtotal: 0,
      total: 150000,
    })

    console.info('DESELECTED_DRAFT_EXCLUDED=SUCCESS')
  })

  it('isolates new reservation drafts', () => {
    const first = emptyReservationDraft()
    const second = emptyReservationDraft()

    first.sideQuantities[10] = 3

    expect(second.sideQuantities).toEqual({})

    console.info('RESERVATION_DRAFT_ISOLATION=SUCCESS')
  })

  it('builds a single reservation revision', () => {
    expect(buildReservationItem(drafts[1])).toEqual({
      food_quantity: 2,
      sides: [{ side: 10, quantity: 3 }],
      drinks: [{ drink: 20, quantity: 1 }],
    })

    console.info('REVISION_PAYLOAD_COMPATIBILITY=SUCCESS')
  })

  it.each([0, -1, 1.5, 100, Infinity, NaN])(
    'rejects invalid food quantity %s',
    (foodQuantity) => {
      expect(() => buildReservationItem({
        ...emptyReservationDraft(),
        foodQuantity,
      })).toThrow()
    },
  )

  it('rejects invalid extra quantities', () => {
    expect(() => buildReservationItem({
      ...emptyReservationDraft(),
      sideQuantities: { 10: -3 },
    })).toThrow()
  })

  it('rejects duplicate menus', () => {
    expect(() => buildReservationBatch(
      [menus[0], menus[0]], drafts, 21,
    )).toThrow()
  })

  it('rejects missing reservation drafts', () => {
    expect(() => buildReservationBatch(
      menus, {}, 21,
    )).toThrow()
  })

  it('rejects unknown selected catalog products', () => {
    expect(() => calculateOrderTotal(
      menus, drafts, [], drinks,
    )).toThrow()
  })

  it('rejects an empty submission', () => {
    expect(() => buildReservationBatch(
      [], drafts, 21,
    )).toThrow()
  })

  it('rejects an invalid building', () => {
    expect(() => buildReservationBatch(
      menus, drafts, 0,
    )).toThrow()
  })
})


describe('Monthly pricing financial boundaries', () => {
  it.each([
    null,
    -1,
    1.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ])('rejects invalid meal price %s', (food_price) => {
    expect(() => calculateOrderTotal(
      [{ ...menus[0], food_price }],
      drafts,
      sides,
      drinks,
    )).toThrow()
  })

  it('accepts a genuine zero-priced reservation', () => {
    expect(calculateOrderTotal(
      [{ ...menus[0], food_price: 0 }],
      { 1: emptyReservationDraft() },
      [],
      [],
    ).total).toBe(0)
  })

  it('rejects multiplication beyond safe integer range', () => {
    expect(() => calculateOrderTotal(
      [{ ...menus[0], food_price: Number.MAX_SAFE_INTEGER }],
      drafts,
      sides,
      drinks,
    )).toThrow()
  })

  it('rejects subtotal overflow', () => {
    expect(() => calculateOrderTotal(
      [
        { ...menus[0], food_price: Number.MAX_SAFE_INTEGER },
        { ...menus[1], food_price: 1 },
      ],
      {
        1: emptyReservationDraft(),
        2: emptyReservationDraft(),
      },
      [],
      [],
    )).toThrow()
  })

  it('rejects combined meal and extra overflow', () => {
    expect(() => calculateOrderTotal(
      [{ ...menus[0], food_price: Number.MAX_SAFE_INTEGER }],
      {
        1: {
          ...emptyReservationDraft(),
          sideQuantities: { 10: 1 },
        },
      },
      sides,
      [],
    )).toThrow()
  })

  it.each([
    'period_missing',
    'period_unlocked',
    'price_missing',
  ] as const)('rejects menu pricing status %s', (pricing_status) => {
    expect(() => calculateOrderTotal(
      [{ ...menus[0], pricing_status }],
      drafts,
      sides,
      drinks,
    )).toThrow()
  })

  it.each([-1, 1.5, NaN, Infinity])(
    'rejects invalid extra price %s',
    (price) => {
      expect(() => calculateOrderTotal(
        menus,
        drafts,
        [{ ...sides[0], price }],
        drinks,
      )).toThrow()
    },
  )
})
