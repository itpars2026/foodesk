// @vitest-environment node

import { describe, expect, it } from 'vitest'
import { formatDigits, formatMoney, formatNumber } from '@/utils/format'

describe('Persian number formatting', () => {
  it.each([
    [1234567, '۱٬۲۳۴٬۵۶۷'],
    [0, '۰'],
    [-123456, '‎−۱۲۳٬۴۵۶'],
  ] as const)('formats number %s', (value, expected) => {
    expect(formatNumber(value)).toBe(expected)
  })

  it('formats money with Toman', () => {
    expect(formatMoney(250000)).toBe('۲۵۰٬۰۰۰ تومان')
  })

  it('preserves ungrouped Jalali year digits', () => {
    expect(formatDigits(1405)).toBe('۱۴۰۵')
  })
})
