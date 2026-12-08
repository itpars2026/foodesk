import { useReservationQueryEvents } from '@/app/reservationQueryEvents'
import { createTestQueryClient } from '@tests/support/queryClient'
import { StrictMode } from 'react'
import { act, render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import {
  RESERVATIONS_CHANGED_EVENT,
} from '@/api/client'

import {
  renderWithQueryClient,
} from '@tests/support/queryClient'

import { queryKeys } from '@/app/queryKeys'

async function notifyChanged() {
  await act(async () => {
    window.dispatchEvent(
      new Event(RESERVATIONS_CHANGED_EVENT),
    )
  })
}

describe('Session reservation query events', () => {
  it('invalidates cached weeks even when WeekPage is not mounted', async () => {
    const { queryClient } =
      renderWithQueryClient(<div />)

    queryClient.setDefaultOptions({
      ...queryClient.getDefaultOptions(),
      queries: {
        ...queryClient.getDefaultOptions().queries,
        gcTime: Infinity,
      },
    })

    const keys = [
      queryKeys.reservations.weekly('2026-12-05'),
      queryKeys.reservations.weekly('2026-12-12'),
      queryKeys.reservations.holidays('2026-12-05'),
      queryKeys.reservations.holidays('2026-12-12'),
      queryKeys.reservations.wallet,
      queryKeys.reservations.history,
      queryKeys.reservations.historySubsidies,
    ]

    for (const key of keys) {
      queryClient.setQueryData(key, [])

      expect(
        queryClient.getQueryState(key)?.isInvalidated,
      ).toBe(false)
    }

    await notifyChanged()

    for (const key of keys) {
      expect(
        queryClient.getQueryState(key)?.isInvalidated,
      ).toBe(true)
    }
  })

  it('preserves unrelated catalog and profile cache entries', async () => {
    const { queryClient } =
      renderWithQueryClient(<div />)

    queryClient.setDefaultOptions({
      ...queryClient.getDefaultOptions(),
      queries: {
        ...queryClient.getDefaultOptions().queries,
        gcTime: Infinity,
      },
    })

    const keys = [
      queryKeys.catalog.sides,
      queryKeys.catalog.drinks,
      queryKeys.catalog.categories,
      queryKeys.profile.details,
      queryKeys.profile.options,
    ]

    for (const key of keys) {
      queryClient.setQueryData(key, [])

      expect(
        queryClient.getQueryState(key)?.isInvalidated,
      ).toBe(false)
    }

    await notifyChanged()

    for (const key of keys) {
      expect(
        queryClient.getQueryState(key)?.isInvalidated,
      ).toBe(false)
    }
  })

  it('registers only one listener during StrictMode replay', async () => {
    const queryClient = createTestQueryClient()

    function Probe() {
      useReservationQueryEvents(queryClient)
      return null
    }

    render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    )

    const spy = vi.spyOn(
      queryClient,
      'invalidateQueries',
    )

    await notifyChanged()

    await waitFor(() => {
      expect(spy).toHaveBeenCalledTimes(5)

      for (const queryKey of [
        queryKeys.reservations.weeklyRoot,
        queryKeys.reservations.holidaysRoot,
        queryKeys.reservations.wallet,
        queryKeys.reports.buildingsRoot,
        queryKeys.reservations.history,
      ]) {
        expect(
          spy.mock.calls.filter(
            ([filters]) =>
              JSON.stringify(filters?.queryKey) ===
              JSON.stringify(queryKey),
          ),
        ).toHaveLength(1)
      }
    })
  })

  it('removes its event listener when the provider unmounts', async () => {
    const view = renderWithQueryClient(<div />)

    const spy = vi.spyOn(
      view.queryClient,
      'invalidateQueries',
    )

    view.unmount()

    await notifyChanged()

    expect(spy).not.toHaveBeenCalled()
  })
})
