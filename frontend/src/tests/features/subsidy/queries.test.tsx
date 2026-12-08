import { useQuery } from '@tanstack/react-query'

import {
  screen,
  waitFor,
} from '@testing-library/react'

import { http, HttpResponse } from 'msw'

import {
  describe,
  expect,
  it,
} from 'vitest'

import { queryKeys } from '@/app/queryKeys'

import {
  createTestQueryClient,
  renderWithQueryClient,
} from '@tests/support/queryClient'

import { server } from '@tests/support/server'

import type {
  SubsidyPreferenceMonth,
} from '@/api/types'

import { subsidyQueries } from '@/features/subsidy/queries'

const endpoint = '*/api/v1/auth/subsidy-preferences'

const firstMonth: SubsidyPreferenceMonth = {
  jalali_year: 1405,
  jalali_month: 9,
  receive_subsidy: true,
  can_change: true,
  deadline: '2026-12-11T06:30:00Z',
}

const secondMonth: SubsidyPreferenceMonth = {
  jalali_year: 1405,
  jalali_month: 10,
  receive_subsidy: false,
  can_change: true,
  deadline: '2027-01-10T06:30:00Z',
}

const response = {
  months: [
    firstMonth,
    secondMonth,
  ],
}

function setupRequests() {
  const requests = {
    preferences: 0,
  }

  server.use(
    http.get(endpoint, () => {
      requests.preferences += 1

      return HttpResponse.json(response)
    }),
  )

  return requests
}

function SubsidyProbe({
  enabled,
}: {
  enabled: boolean
}) {
  const query = useQuery(
    subsidyQueries.preferences(enabled),
  )

  return (
    <>
      <div data-testid="status">
        {query.status}
      </div>

      <div data-testid="fetch-status">
        {query.fetchStatus}
      </div>

      <div data-testid="months">
        {enabled
          ? query.data?.months.length ?? 0
          : 0}
      </div>
    </>
  )
}

describe('Monthly subsidy query policies', () => {
  it('uses a private key independent from historical subsidy data', () => {
    expect(
      subsidyQueries.preferences(true).queryKey,
    ).toEqual([
      'private',
      'profile',
      'subsidy-preferences',
    ])

    expect(
      subsidyQueries.preferences(true).queryKey,
    ).not.toEqual(
      queryKeys.reservations.historySubsidies,
    )
  })

  it('preserves deadline-sensitive freshness', () => {
    expect(
      subsidyQueries.preferences(true),
    ).toMatchObject({
      enabled: true,
      staleTime: 0,
      gcTime: 300000,
      retry: false,
      refetchOnMount: 'always',
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    })

    expect(
      subsidyQueries.preferences(false).enabled,
    ).toBe(false)
  })
})

describe('Monthly subsidy HTTP query contracts', () => {
  it('preserves month values and backend deadlines', async () => {
    const client = createTestQueryClient()

    const requests = setupRequests()

    try {
      expect(
        await client.fetchQuery(
          subsidyQueries.preferences(true),
        ),
      ).toEqual(response)

      expect(requests.preferences).toBe(1)

      console.info(
        'SUBSIDY_HTTP_CONTRACT=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('does not automatically fetch disabled subsidy preferences', async () => {
    const requests = setupRequests()

    renderWithQueryClient(
      <SubsidyProbe enabled={false} />,
    )

    expect(
      screen.getByTestId('fetch-status'),
    ).toHaveTextContent('idle')

    expect(
      screen.getByTestId('months'),
    ).toHaveTextContent('0')

    await new Promise<void>(resolve => {
      setTimeout(resolve, 100)
    })

    expect(requests.preferences).toBe(0)

    console.info(
      'SUBSIDY_DISABLED_NO_HTTP=SUCCESS',
    )
  })

  it('loads preferences when the feature is enabled', async () => {
    const requests = setupRequests()

    renderWithQueryClient(
      <SubsidyProbe enabled />,
    )

    await waitFor(() => {
      expect(
        screen.getByTestId('months'),
      ).toHaveTextContent('2')

      expect(
        screen.getByTestId('status'),
      ).toHaveTextContent('success')
    })

    expect(requests.preferences).toBe(1)

    console.info(
      'SUBSIDY_ENABLED_HTTP=SUCCESS',
    )
  })

  it('deduplicates concurrent preference requests', async () => {
    const client = createTestQueryClient()

    const requests = setupRequests()

    try {
      const results = await Promise.all([
        client.fetchQuery(
          subsidyQueries.preferences(true),
        ),

        client.fetchQuery(
          subsidyQueries.preferences(true),
        ),

        client.fetchQuery(
          subsidyQueries.preferences(true),
        ),
      ])

      expect(results).toEqual([
        response,
        response,
        response,
      ])

      expect(requests.preferences).toBe(1)

      console.info(
        'SUBSIDY_QUERY_DEDUPLICATION=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('fetches fresh preferences on repeated explicit requests', async () => {
    const client = createTestQueryClient()

    const requests = setupRequests()

    try {
      for (let index = 0; index < 5; index += 1) {
        await client.fetchQuery(
          subsidyQueries.preferences(true),
        )
      }

      expect(requests.preferences).toBe(5)

      console.info(
        'SUBSIDY_PREFERENCES_FRESHNESS=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('refreshes eligibility when the backend locks a month', async () => {
    const client = createTestQueryClient()

    let requests = 0

    server.use(
      http.get(endpoint, () => {
        requests += 1

        return HttpResponse.json({
          months: [
            {
              ...firstMonth,
              can_change: requests === 1,
            },
            secondMonth,
          ],
        })
      }),
    )

    try {
      const before = await client.fetchQuery(
        subsidyQueries.preferences(true),
      )

      expect(
        before.months[0].can_change,
      ).toBe(true)

      const after = await client.fetchQuery(
        subsidyQueries.preferences(true),
      )

      expect(
        after.months[0].can_change,
      ).toBe(false)

      expect(
        after.months[0].deadline,
      ).toBe(firstMonth.deadline)

      expect(
        after.months[1].can_change,
      ).toBe(true)

      expect(requests).toBe(2)

      console.info(
        'SUBSIDY_DEADLINE_ELIGIBILITY_REFRESH=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('does not retry a failed preferences request', async () => {
    const client = createTestQueryClient()

    let requests = 0

    server.use(
      http.get(endpoint, () => {
        requests += 1

        return HttpResponse.json(
          { detail: 'Unavailable' },
          { status: 503 },
        )
      }),
    )

    try {
      await expect(
        client.fetchQuery(
          subsidyQueries.preferences(true),
        ),
      ).rejects.toMatchObject({
        status: 503,
      })

      expect(requests).toBe(1)

      console.info(
        'SUBSIDY_QUERY_NO_AUTO_RETRY=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('rejects cancelled stale eligibility data', async () => {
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

    const freshResponse = {
      months: [
        {
          ...firstMonth,
          can_change: false,
        },
        secondMonth,
      ],
    }

    server.use(
      http.get(endpoint, async () => {
        requests += 1

        if (requests === 1) {
          started()

          await pending

          return HttpResponse.json(response)
        }

        return HttpResponse.json(freshResponse)
      }),
    )

    try {
      const oldRequest = client.fetchQuery(
        subsidyQueries.preferences(true),
      ).then(
        () => 'resolved',
        () => 'cancelled',
      )

      await requestStarted

      await client.cancelQueries({
        queryKey:
          queryKeys.profile.subsidyPreferences,
        exact: true,
      })

      expect(
        await client.fetchQuery(
          subsidyQueries.preferences(true),
        ),
      ).toEqual(freshResponse)

      release()

      expect(await oldRequest).toBe('cancelled')

      await new Promise<void>(resolve => {
        setTimeout(resolve, 100)
      })

      expect(
        client.getQueryData(
          queryKeys.profile.subsidyPreferences,
        ),
      ).toEqual(freshResponse)

      expect(requests).toBe(2)

      console.info(
        'SUBSIDY_STALE_ELIGIBILITY_REJECTED=SUCCESS',
      )
    } finally {
      release()
      client.clear()
    }
  })
})
