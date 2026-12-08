import { QueryClient } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { server } from '@tests/support/server'
import { profileQueries } from '@/features/profile/queries'

const profile = {
  personnel_number: '1001',
  building: 1,
  building_number: '21001',
  department: 2,
  department_number: '101',
}

const options = {
  buildings: [
    { id: 1, number: '21001' },
    { id: 3, number: '21003' },
  ],

  departments: [
    { id: 2, number: '101' },
    { id: 4, number: '104' },
  ],
}

function setupRequests() {
  const requests = {
    profile: 0,
    options: 0,
  }

  server.use(
    http.get(
      '*/api/v1/auth/profile',
      () => {
        requests.profile += 1
        return HttpResponse.json(profile)
      },
    ),

    http.get(
      '*/api/v1/auth/profile-options',
      () => {
        requests.options += 1
        return HttpResponse.json(options)
      },
    ),
  )

  return requests
}

function setupClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: Infinity,
      },
    },
  })
}

describe('Profile query policies', () => {
  it('uses the existing private profile keys', () => {
    expect(
      profileQueries.details().queryKey,
    ).toEqual(queryKeys.profile.details)

    expect(
      profileQueries.options().queryKey,
    ).toEqual(queryKeys.profile.options)

    expect(
      profileQueries.details().queryKey[0],
    ).toBe('private')

    expect(
      profileQueries.options().queryKey[0],
    ).toBe('private')
  })

  it('preserves profile freshness and shared options caching', () => {
    expect(profileQueries.details()).toMatchObject({
      staleTime: 0,
      gcTime: 300000,
      refetchOnMount: 'always',
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    })

    expect(profileQueries.options()).toMatchObject({
      staleTime: 300000,
      gcTime: 300000,
      refetchOnMount: true,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    })
  })
})

describe('Profile HTTP query contracts', () => {
  it('loads the existing profile and options endpoints', async () => {
    const client = setupClient()
    const requests = setupRequests()

    try {
      const [details, available] = await Promise.all([
        client.fetchQuery(profileQueries.details()),
        client.fetchQuery(profileQueries.options()),
      ])

      expect(details).toEqual(profile)
      expect(available).toEqual(options)

      expect(requests).toEqual({
        profile: 1,
        options: 1,
      })
    } finally {
      client.clear()
    }
  })

  it('reuses profile options across five sequential consumers', async () => {
    const client = setupClient()
    const requests = setupRequests()

    try {
      for (let index = 0; index < 5; index += 1) {
        expect(
          await client.fetchQuery(
            profileQueries.options(),
          ),
        ).toEqual(options)
      }

      expect(requests.options).toBe(1)
      expect(requests.profile).toBe(0)

      console.info(
        'PROFILE_SHARED_OPTIONS_CACHE=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('fetches fresh profile details on explicit requests', async () => {
    const client = setupClient()
    const requests = setupRequests()

    try {
      for (let index = 0; index < 5; index += 1) {
        await client.fetchQuery(
          profileQueries.details(),
        )
      }

      expect(requests.profile).toBe(5)

      console.info(
        'PROFILE_DETAILS_FRESHNESS=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('deduplicates concurrent profile requests', async () => {
    const client = setupClient()
    const requests = setupRequests()

    try {
      const results = await Promise.all([
        client.fetchQuery(profileQueries.details()),
        client.fetchQuery(profileQueries.details()),
        client.fetchQuery(profileQueries.details()),
      ])

      expect(results).toEqual([
        profile,
        profile,
        profile,
      ])

      expect(requests.profile).toBe(1)

      console.info(
        'PROFILE_QUERY_DEDUPLICATION=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('does not retry a failed profile request', async () => {
    const client = setupClient()
    let requests = 0

    server.use(
      http.get(
        '*/api/v1/auth/profile',
        () => {
          requests += 1

          return HttpResponse.json(
            { detail: 'Unavailable' },
            { status: 503 },
          )
        },
      ),
    )

    try {
      await expect(
        client.fetchQuery(
          profileQueries.details(),
        ),
      ).rejects.toMatchObject({
        status: 503,
      })

      expect(requests).toBe(1)

      console.info(
        'PROFILE_FAILED_QUERY_NO_RETRY=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('does not publish a cancelled profile response', async () => {
    const client = setupClient()

    let requests = 0
    let release!: () => void
    let started!: () => void

    const pending = new Promise<void>(
      (resolve) => {
        release = resolve
      },
    )

    const requestStarted = new Promise<void>(
      (resolve) => {
        started = resolve
      },
    )

    server.use(
      http.get(
        '*/api/v1/auth/profile',
        async () => {
          requests += 1
          started()

          await pending

          return HttpResponse.json(profile)
        },
      ),
    )

    try {
      const operation = client.fetchQuery(
        profileQueries.details(),
      ).then(
        () => 'resolved',
        () => 'cancelled',
      )

      await requestStarted

      await client.cancelQueries({
        queryKey: queryKeys.profile.details,
        exact: true,
      })

      release()

      expect(await operation).toBe('cancelled')

      await new Promise<void>((resolve) => {
        setTimeout(resolve, 100)
      })

      expect(requests).toBe(1)

      expect(
        client.getQueryData(
          queryKeys.profile.details,
        ),
      ).toBeUndefined()

      expect(
        client.getQueryState(
          queryKeys.profile.details,
        )?.fetchStatus,
      ).toBe('idle')

      console.info(
        'PROFILE_CANCELLED_RESPONSE_REJECTED=SUCCESS',
      )
    } finally {
      release()
      client.clear()
    }
  })
})
