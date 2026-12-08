import { useQuery } from '@tanstack/react-query'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import {
  createTestQueryClient,
  renderWithQueryClient,
} from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { historyQueries } from '@/features/history/queries'

const reservation = {
  id: 301,
  menu: 101,
  menu_date: '2026-11-12',
  food_name: 'غذای آزمایشی',
  status: 'res',
  current_item: null,
  history: [],
  total_price: 200000,
}

const subsidies = {
  months: [
    {
      jalali_month: '1405-08',
      status: 'دریافت یارانه',
    },
  ],
}

function setupRequests() {
  const requests = {
    reservations: 0,
    subsidies: 0,
  }

  server.use(
    http.get('*/api/v1/reservations', () => {
      requests.reservations += 1
      return HttpResponse.json([reservation])
    }),

    http.get(
      '*/api/v1/reservations/history-subsidies',
      () => {
        requests.subsidies += 1
        return HttpResponse.json(subsidies)
      },
    ),
  )

  return requests
}

function HistoryProbe({
  enabled,
}: {
  enabled: boolean
}) {
  const history = useQuery(
    historyQueries.reservations(),
  )

  const subsidy = useQuery(
    historyQueries.subsidies(enabled),
  )

  return (
    <>
      <div data-testid="history">
        {history.data?.length ?? 0}
      </div>

      <div data-testid="subsidies">
        {subsidy.data?.months.length ?? 0}
      </div>
    </>
  )
}

describe('History query policies', () => {
  it('uses the existing private history key', () => {
    expect(
      historyQueries.reservations().queryKey,
    ).toEqual([
      'private',
      'reservations',
      'history',
    ])

    expect(
      historyQueries.subsidies(true).queryKey,
    ).toEqual([
      ...queryKeys.reservations.history,
      'subsidies',
    ])
  })

  it('preserves financial data freshness', () => {
    for (const options of [
      historyQueries.reservations(),
      historyQueries.subsidies(true),
    ]) {
      expect(options).toMatchObject({
        staleTime: 0,
        gcTime: 300000,
        retry: false,
        refetchOnMount: 'always',
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      })
    }
  })
})

describe('History query HTTP contracts', () => {
  it('loads reservation snapshots without changing their values', async () => {
    const client = createTestQueryClient()
    const requests = setupRequests()

    try {
      expect(
        await client.fetchQuery(
          historyQueries.reservations(),
        ),
      ).toEqual([reservation])

      expect(requests.reservations).toBe(1)
      expect(requests.subsidies).toBe(0)

      console.info(
        'HISTORY_HTTP_CONTRACT=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('loads monthly subsidy statuses from the existing endpoint', async () => {
    const client = createTestQueryClient()
    const requests = setupRequests()

    try {
      expect(
        await client.fetchQuery(
          historyQueries.subsidies(true),
        ),
      ).toEqual(subsidies)

      expect(requests.subsidies).toBe(1)
      expect(requests.reservations).toBe(0)

      console.info(
        'HISTORY_SUBSIDY_HTTP_CONTRACT=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('does not request subsidy history when disabled', async () => {
    const requests = setupRequests()

    renderWithQueryClient(
      <HistoryProbe enabled={false} />,
    )

    await waitFor(() => {
      expect(
        screen.getByTestId('history'),
      ).toHaveTextContent('1')
    })

    expect(requests.reservations).toBe(1)
    expect(requests.subsidies).toBe(0)

    console.info(
      'HISTORY_DISABLED_SUBSIDY_NO_HTTP=SUCCESS',
    )
  })

  it('loads both queries when subsidy is enabled', async () => {
    const requests = setupRequests()

    renderWithQueryClient(
      <HistoryProbe enabled />,
    )

    await waitFor(() => {
      expect(
        screen.getByTestId('history'),
      ).toHaveTextContent('1')

      expect(
        screen.getByTestId('subsidies'),
      ).toHaveTextContent('1')
    })

    expect(requests).toEqual({
      reservations: 1,
      subsidies: 1,
    })

    console.info(
      'HISTORY_ENABLED_SUBSIDY_HTTP=SUCCESS',
    )
  })

  it('deduplicates concurrent history requests', async () => {
    const client = createTestQueryClient()
    const requests = setupRequests()

    try {
      const results = await Promise.all([
        client.fetchQuery(
          historyQueries.reservations(),
        ),
        client.fetchQuery(
          historyQueries.reservations(),
        ),
        client.fetchQuery(
          historyQueries.reservations(),
        ),
      ])

      expect(results).toEqual([
        [reservation],
        [reservation],
        [reservation],
      ])

      expect(requests.reservations).toBe(1)

      console.info(
        'HISTORY_QUERY_DEDUPLICATION=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('fetches fresh history on repeated explicit requests', async () => {
    const client = createTestQueryClient()
    const requests = setupRequests()

    try {
      for (let index = 0; index < 5; index += 1) {
        await client.fetchQuery(
          historyQueries.reservations(),
        )
      }

      expect(requests.reservations).toBe(5)

      console.info(
        'HISTORY_FINANCIAL_FRESHNESS=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('preserves previous history when a refresh fails', async () => {
    const client = createTestQueryClient()

    let requests = 0

    server.use(
      http.get('*/api/v1/reservations', () => {
        requests += 1

        if (requests === 1) {
          return HttpResponse.json([reservation])
        }

        return HttpResponse.json(
          { detail: 'Unavailable' },
          { status: 503 },
        )
      }),
    )

    try {
      await client.fetchQuery(
        historyQueries.reservations(),
      )

      await expect(
        client.fetchQuery(
          historyQueries.reservations(),
        ),
      ).rejects.toMatchObject({
        status: 503,
      })

      expect(requests).toBe(2)

      expect(
        client.getQueryData(
          queryKeys.reservations.history,
        ),
      ).toEqual([reservation])

      expect(
        client.getQueryState(
          queryKeys.reservations.history,
        )?.status,
      ).toBe('error')

      console.info(
        'HISTORY_FAILED_REFRESH_PRESERVED=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('invalidates history and subsidy history using the shared root', async () => {
    const client = createTestQueryClient()

    client.setQueryDefaults(
      queryKeys.reservations.history,
      { gcTime: Infinity },
    )

    client.setQueryDefaults(
      queryKeys.reservations.wallet,
      { gcTime: Infinity },
    )

    try {
      const requests = setupRequests()

      await client.fetchQuery(
        historyQueries.reservations(),
      )

      await client.fetchQuery(
        historyQueries.subsidies(true),
      )

      client.setQueryData(
        queryKeys.reservations.wallet,
        { total: 0 },
      )

      await client.invalidateQueries({
        queryKey: queryKeys.reservations.history,
        refetchType: 'active',
      })

      expect(
        client.getQueryState(
          queryKeys.reservations.history,
        )?.isInvalidated,
      ).toBe(true)

      expect(
        client.getQueryState(
          queryKeys.reservations.historySubsidies,
        )?.isInvalidated,
      ).toBe(true)

      expect(
        client.getQueryState(
          queryKeys.reservations.wallet,
        )?.isInvalidated,
      ).toBe(false)

      expect(requests).toEqual({
        reservations: 1,
        subsidies: 1,
      })

      console.info(
        'HISTORY_TARGETED_INVALIDATION=SUCCESS',
      )

      console.info(
        'HISTORY_INACTIVE_NO_EXTRA_HTTP=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('rejects a cancelled stale response after a newer history fetch', async () => {
    const client = createTestQueryClient()

    let requests = 0
    let release!: () => void
    let started!: () => void

    const pending = new Promise<void>(
      resolve => { release = resolve },
    )

    const requestStarted = new Promise<void>(
      resolve => { started = resolve },
    )

    const freshReservation = {
      ...reservation,
      status: 'can',
      total_price: 0,
    }

    server.use(
      http.get(
        '*/api/v1/reservations',
        async () => {
          requests += 1

          if (requests === 1) {
            started()
            await pending
            return HttpResponse.json([reservation])
          }

          return HttpResponse.json([
            freshReservation,
          ])
        },
      ),
    )

    try {
      const oldRequest = client.fetchQuery(
        historyQueries.reservations(),
      ).then(
        () => 'resolved',
        () => 'cancelled',
      )

      await requestStarted

      await client.cancelQueries({
        queryKey: queryKeys.reservations.history,
        exact: true,
      })

      expect(
        await client.fetchQuery(
          historyQueries.reservations(),
        ),
      ).toEqual([freshReservation])

      release()

      expect(await oldRequest).toBe('cancelled')

      await new Promise<void>(resolve => {
        setTimeout(resolve, 100)
      })

      expect(requests).toBe(2)

      expect(
        client.getQueryData(
          queryKeys.reservations.history,
        ),
      ).toEqual([freshReservation])

      console.info(
        'HISTORY_STALE_RESPONSE_REJECTED=SUCCESS',
      )
    } finally {
      release()
      client.clear()
    }
  })
})
