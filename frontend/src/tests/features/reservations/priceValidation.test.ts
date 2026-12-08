import { describe, expect, it } from 'vitest'

import type {
  CatalogItem,
  WeeklyMenu,
} from '@/api/types'

import {
  selectedCatalogPricesMatch,
  selectedMenuPricesMatch,
} from '@/features/reservations/priceValidation'

const product: CatalogItem = {
  id: 1,
  name: 'محصول آزمایشی',
  price: 10000,
  image: null,
  image_data: {
    url: '/static/images/defaults/default-food.webp',
    alt: 'محصول آزمایشی',
  },
}

const menu: WeeklyMenu = {
  id: 101,
  date: '2026-12-07',
  food_name: 'غذای آزمایشی',
  food_price: 100000,
  food_image: null,
  food_image_data: {
    url: '/static/images/defaults/default-food.webp',
    alt: 'غذای آزمایشی',
  },
  reservation: null,
  can_reserve: true,
  is_holiday: false,
  holiday_description: null,
}

describe('Reservation price validation', () => {
  it('accepts unchanged selected product prices', () => {
    expect(
      selectedCatalogPricesMatch(
        [product],
        [{ ...product }],
        { 1: 2 },
      ),
    ).toBe(true)
  })

  it('rejects a changed selected product price', () => {
    expect(
      selectedCatalogPricesMatch(
        [product],
        [{ ...product, price: 20000 }],
        { 1: 1 },
      ),
    ).toBe(false)
  })

  it('rejects a removed selected product', () => {
    expect(
      selectedCatalogPricesMatch(
        [product],
        [],
        { 1: 1 },
      ),
    ).toBe(false)
  })

  it('ignores prices of unselected products', () => {
    expect(
      selectedCatalogPricesMatch(
        [product],
        [{ ...product, price: 20000 }],
        {},
      ),
    ).toBe(true)
  })

  it('accepts unchanged available menus', () => {
    expect(
      selectedMenuPricesMatch(
        [menu],
        [{ ...menu }],
      ),
    ).toBe(true)
  })

  it('rejects a changed meal price', () => {
    expect(
      selectedMenuPricesMatch(
        [menu],
        [{ ...menu, food_price: 150000 }],
      ),
    ).toBe(false)
  })

  it('rejects a menu that is no longer reservable', () => {
    expect(
      selectedMenuPricesMatch(
        [menu],
        [{ ...menu, can_reserve: false }],
      ),
    ).toBe(false)
  })

  it('rejects a newly declared organizational holiday', () => {
    expect(
      selectedMenuPricesMatch(
        [menu],
        [{ ...menu, is_holiday: true }],
      ),
    ).toBe(false)
  })

  it('rejects a removed menu', () => {
    expect(
      selectedMenuPricesMatch([menu], []),
    ).toBe(false)
  })

  it('rejects an incomplete multi-food selection', () => {
    const second = { ...menu, id: 102 }

    expect(
      selectedMenuPricesMatch(
        [menu, second],
        [menu],
      ),
    ).toBe(false)
  })
})
