import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'

import {
  reservationQueries,
  reservationCatalogQueries,
} from '@/features/reservations/queries'

describe('Reservation query policies', () => {
  it('uses distinct cache keys for different weeks', () => {
    expect(
      reservationQueries.weekly('2026-12-05').queryKey,
    ).not.toEqual(
      reservationQueries.weekly('2026-12-12').queryKey,
    )
  })

  it('separates weekly menu and holiday cache entries', () => {
    const date = '2026-12-05'

    expect(
      reservationQueries.weekly(date).queryKey,
    ).not.toEqual(
      reservationQueries.holidays(date).queryKey,
    )
  })

  it('does not mark weekly reservation data as fresh', () => {
    expect(
      reservationQueries.weekly('2026-12-05').staleTime,
    ).toBe(0)
  })

  it('does not mark weekly holidays as fresh', () => {
    expect(
      reservationQueries.holidays('2026-12-05').staleTime,
    ).toBe(0)
  })

  it('caches side and drink catalog data for two minutes', () => {
    expect(
      reservationCatalogQueries.sides().staleTime,
    ).toBe(120000)

    expect(
      reservationCatalogQueries.drinks().staleTime,
    ).toBe(120000)
  })

  it('uses the shared categories key and five-minute freshness', () => {
    const options = reservationCatalogQueries.categories()

    expect(options.queryKey).toEqual(
      queryKeys.catalog.categories,
    )

    expect(options.staleTime).toBe(300000)
  })
})


describe('Monthly pricing query isolation', () => {
  it('separates months within the same year', () => {
    expect(
      reservationQueries.monthlyPricing(1405, 9).queryKey,
    ).not.toEqual(
      reservationQueries.monthlyPricing(1405, 10).queryKey,
    )
  })

  it('separates identical months in different years', () => {
    expect(
      reservationQueries.monthlyPricing(1405, 9).queryKey,
    ).not.toEqual(
      reservationQueries.monthlyPricing(1406, 9).queryKey,
    )
  })

  it('uses the private monthly pricing namespace', () => {
    expect(
      reservationQueries.monthlyPricing(1405, 9).queryKey,
    ).toEqual([
      ...queryKeys.reservations.monthlyPricingRoot,
      1405,
      9,
    ])
  })

  it('keeps authoritative monthly prices stale', () => {
    expect(
      reservationQueries.monthlyPricing(1405, 9).staleTime,
    ).toBe(0)
  })
})
