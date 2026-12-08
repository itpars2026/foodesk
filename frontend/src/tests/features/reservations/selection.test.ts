import { describe, expect, it } from 'vitest'

import { initialQuantities } from '@/features/reservations/selection'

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
