import { useState } from 'react'
import {
  act,
  screen,
  waitFor,
} from '@testing-library/react'

import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import {
  RESERVATIONS_CHANGED_EVENT,
} from '@/api/client'

import { queryKeys } from '@/app/queryKeys'
import { SessionQueryProvider } from '@/app/sessionQueryProvider'

import {
  mockSubsidyFeature,
  renderWithBranding,
} from '@tests/support/featureFlags'

import {
  renderWithQueryClient,
} from '@tests/support/queryClient'

import { server } from '@tests/support/server'
import HistoryPage from '@/pages/HistoryPage'

function setupHistoryRequests() {
  const requests = {
    reservations: 0,
    subsidies: 0,
    export: 0,
  }

  server.use(
    http.get('*/api/v1/reservations', () => {
      requests.reservations += 1
      return HttpResponse.json([])
    }),

    http.get(
      '*/api/v1/reservations/history-subsidies',
      () => {
        requests.subsidies += 1

        return HttpResponse.json({
          months: [],
        })
      },
    ),

    http.get(
      '*/api/v1/reservations/history-export',
      () => {
        requests.export += 1

        return new HttpResponse(
          new Uint8Array([80, 75, 3, 4]),
        )
      },
    ),
  )

  return requests
}

function NavigationHarness() {
  const [open, setOpen] = useState(true)

  return (
    <>
      <button onClick={() => setOpen(value => !value)}>
        Toggle history
      </button>

      {open && <HistoryPage />}
    </>
  )
}

async function waitForHistory() {
  await screen.findByText(
    'هنوز رزروی ثبت نکرده‌ای',
  )
}

async function notifyChanged() {
  await act(async () => {
    window.dispatchEvent(
      new Event(RESERVATIONS_CHANGED_EVENT),
    )
  })
}

describe('History HTTP request efficiency', () => {
  it('loads reservation history without disabled subsidy requests', async () => {
    const requests = setupHistoryRequests()

    renderWithQueryClient(<HistoryPage />)

    await waitForHistory()

    expect(requests).toEqual({
      reservations: 1,
      subsidies: 0,
      export: 0,
    })

    console.info(
      `OPTIMIZED_HISTORY_INITIAL=${JSON.stringify(requests)}`,
    )
  })

  it('fetches fresh financial history on five route openings', async () => {
    const requests = setupHistoryRequests()
    const user = userEvent.setup()

    renderWithQueryClient(<NavigationHarness />)

    for (let index = 0; index < 5; index += 1) {
      await waitForHistory()

      expect(requests.reservations).toBe(index + 1)

      if (index < 4) {
        const toggle = screen.getByRole('button', {
          name: 'Toggle history',
        })

        await user.click(toggle)

        expect(
          screen.queryByRole('heading', {
            name: 'سوابق رزرو',
          }),
        ).not.toBeInTheDocument()

        await user.click(toggle)
      }
    }

    expect(requests).toEqual({
      reservations: 5,
      subsidies: 0,
      export: 0,
    })

    console.info(
      `OPTIMIZED_HISTORY_FIVE_OPENS=${JSON.stringify(requests)}`,
    )
  })

  it('refreshes history only once after a reservation event', async () => {
    const requests = setupHistoryRequests()

    renderWithQueryClient(<HistoryPage />)

    await waitForHistory()
    await notifyChanged()

    await waitFor(() => {
      expect(requests.reservations).toBe(2)
    })

    await waitForHistory()

    expect(requests).toEqual({
      reservations: 2,
      subsidies: 0,
      export: 0,
    })

    console.info(
      `OPTIMIZED_HISTORY_RESERVATION_EVENT=${JSON.stringify(requests)}`,
    )

    console.info(
      'HISTORY_SINGLE_EVENT_REFRESH=SUCCESS',
    )
  })
})

describe('History cache and feature safety', () => {
  it('refreshes reservation and subsidy history when subsidy is enabled', async () => {
    const requests = setupHistoryRequests()

    mockSubsidyFeature(true)

    renderWithBranding(
      <SessionQueryProvider userId={1}>
        <HistoryPage />
      </SessionQueryProvider>,
    )

    await waitForHistory()

    await waitFor(() => {
      expect(requests).toEqual({
        reservations: 1,
        subsidies: 1,
        export: 0,
      })
    })

    await notifyChanged()

    await waitFor(() => {
      expect(requests).toEqual({
        reservations: 2,
        subsidies: 2,
        export: 0,
      })
    })

    console.info(
      'HISTORY_ENABLED_SUBSIDY_EVENT_REFRESH=SUCCESS',
    )
  })

  it('invalidates inactive history without another HTTP request', async () => {
    const requests = setupHistoryRequests()
    const user = userEvent.setup()

    const { queryClient } =
      renderWithQueryClient(<NavigationHarness />)

    await waitForHistory()

    const toggle = screen.getByRole('button', {
      name: 'Toggle history',
    })

    await user.click(toggle)

    expect(requests.reservations).toBe(1)

    await notifyChanged()

    await waitFor(() => {
      expect(
        queryClient.getQueryState(
          queryKeys.reservations.history,
        )?.isInvalidated,
      ).toBe(true)
    })

    expect(requests.reservations).toBe(1)

    await user.click(toggle)
    await waitForHistory()

    expect(requests.reservations).toBe(2)

    console.info(
      'HISTORY_INACTIVE_EVENT_NO_HTTP=SUCCESS',
    )
  })

  it('keeps disabled subsidy data hidden even if cached', async () => {
    const requests = setupHistoryRequests()

    const { queryClient } =
      renderWithQueryClient(<HistoryPage />)

    queryClient.setQueryData(
      queryKeys.reservations.historySubsidies,
      {
        months: [{
          jalali_month: '1405-08',
          status: 'دریافت یارانه',
        }],
      },
    )

    await waitForHistory()
    await notifyChanged()
    await waitForHistory()

    expect(requests.subsidies).toBe(0)

    expect(
      screen.queryByText('دریافت یارانه'),
    ).not.toBeInTheDocument()

    console.info(
      'HISTORY_DISABLED_SUBSIDY_CACHE_HIDDEN=SUCCESS',
    )
  })
})
