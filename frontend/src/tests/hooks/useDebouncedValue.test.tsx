import {
  act,
  renderHook,
} from '@testing-library/react'

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { useDebouncedValue } from '@/hooks/useDebouncedValue'

describe('Debounced search value', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('returns the initial value immediately', () => {
    const { result } = renderHook(
      () => useDebouncedValue('001234', 250),
    )

    expect(result.current).toBe('001234')
  })

  it('waits for the configured debounce interval', () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, 250),
      {
        initialProps: {
          value: '',
        },
      },
    )

    rerender({ value: '001234' })

    act(() => {
      vi.advanceTimersByTime(249)
    })

    expect(result.current).toBe('')

    act(() => {
      vi.advanceTimersByTime(1)
    })

    expect(result.current).toBe('001234')
  })

  it('publishes only the final value after rapid typing', () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, 250),
      {
        initialProps: {
          value: '',
        },
      },
    )

    for (const value of [
      '0',
      '00',
      '001',
      '0012',
      '00123',
    ]) {
      rerender({ value })

      act(() => {
        vi.advanceTimersByTime(50)
      })

      expect(result.current).toBe('')
    }

    rerender({ value: '001234' })

    act(() => {
      vi.advanceTimersByTime(249)
    })

    expect(result.current).toBe('')

    act(() => {
      vi.advanceTimersByTime(1)
    })

    expect(result.current).toBe('001234')

    console.info(
      'GROUP_SEARCH_DEBOUNCE_VERIFIED=SUCCESS',
    )
  })

  it('restarts the timer when the delay changes', () => {
    const { result, rerender } = renderHook(
      ({ value, delay }) =>
        useDebouncedValue(value, delay),
      {
        initialProps: {
          value: '',
          delay: 250,
        },
      },
    )

    rerender({
      value: 'Ali',
      delay: 250,
    })

    act(() => {
      vi.advanceTimersByTime(100)
    })

    rerender({
      value: 'Ali',
      delay: 500,
    })

    act(() => {
      vi.advanceTimersByTime(499)
    })

    expect(result.current).toBe('')

    act(() => {
      vi.advanceTimersByTime(1)
    })

    expect(result.current).toBe('Ali')
  })

  it('clears pending timers on unmount', () => {
    const { rerender, unmount } = renderHook(
      ({ value }) => useDebouncedValue(value),
      {
        initialProps: {
          value: '',
        },
      },
    )

    rerender({ value: '001234' })

    expect(vi.getTimerCount()).toBe(1)

    unmount()

    expect(vi.getTimerCount()).toBe(0)

    console.info(
      'GROUP_SEARCH_TIMER_CLEANUP=SUCCESS',
    )
  })
})
