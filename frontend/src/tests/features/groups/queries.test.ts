import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { createTestQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { groupQueries } from '@/features/groups/queries'

describe('Groups query policies', () => {
  it('uses the private groups list key', () => {
    const options = groupQueries.list()

    expect(options.queryKey).toEqual(
      queryKeys.groups.list,
    )

    expect(options.staleTime).toBe(0)
    expect(options.refetchOnMount).toBe('always')
  })

  it('caches assignable permissions for five minutes', () => {
    const options = groupQueries.permissions()

    expect(options.queryKey).toEqual(
      queryKeys.groups.permissions,
    )

    expect(options.staleTime).toBe(300000)
    expect(options.refetchOnMount).toBe(true)
  })

  it('shares employee data independently of group IDs', () => {
    const options = groupQueries.employees()

    expect(options.queryKey).toEqual(
      queryKeys.groups.employees,
    )

    expect(options.staleTime).toBe(120000)
    expect(options.refetchOnMount).toBe(true)
  })

  it('isolates members belonging to different groups', () => {
    expect(
      groupQueries.members(1).queryKey,
    ).toEqual(
      queryKeys.groups.members(1),
    )

    expect(
      groupQueries.members(1).queryKey,
    ).not.toEqual(
      groupQueries.members(2).queryKey,
    )

    expect(
      groupQueries.members(1).staleTime,
    ).toBe(0)

    expect(
      groupQueries.members(1).refetchOnMount,
    ).toBe('always')
  })

  it('uses consistent private query lifecycle policies', () => {
    const options = [
      groupQueries.list(),
      groupQueries.permissions(),
      groupQueries.employees(),
      groupQueries.members(1),
    ]

    for (const option of options) {
      expect(option.queryKey[0]).toBe('private')
      expect(option.gcTime).toBe(300000)
      expect(option.retry).toBe(false)
      expect(option.refetchOnWindowFocus).toBe(false)
      expect(option.refetchOnReconnect).toBe(false)
    }
  })
})

describe('Groups query HTTP contracts', () => {
  it('loads the groups list from the correct endpoint', async () => {
    const client = createTestQueryClient()
    let calls = 0

    const groups = [
      {
        id: 2,
        name: 'FoodOperator',
        permissions: [10],
        is_system: false,
      },
    ]

    server.use(
      http.get('*/api/v1/groups', () => {
        calls += 1
        return HttpResponse.json(groups)
      }),
    )

    try {
      expect(
        await client.fetchQuery(groupQueries.list()),
      ).toEqual(groups)

      expect(calls).toBe(1)

      expect(
        client.getQueryData(queryKeys.groups.list),
      ).toEqual(groups)
    } finally {
      client.clear()
    }
  })

  it('loads assignable permissions', async () => {
    const client = createTestQueryClient()
    let calls = 0

    server.use(
      http.get('*/api/v1/permissions', () => {
        calls += 1
        return HttpResponse.json([
          {
            id: 10,
            app_label: 'food',
            codename: 'add_food',
            name: 'Can add food',
          },
        ])
      }),
    )

    try {
      const result = await client.fetchQuery(
        groupQueries.permissions(),
      )

      expect(result).toHaveLength(1)
      expect(result[0].codename).toBe('add_food')
      expect(calls).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('loads assignable employees', async () => {
    const client = createTestQueryClient()
    let calls = 0

    server.use(
      http.get('*/api/v1/employees', () => {
        calls += 1

        return HttpResponse.json([
          {
            id: 42,
            personnel_number: '001234',
            first_name: 'Ali',
            last_name: 'Ahmadi',
            is_active: true,
          },
        ])
      }),
    )

    try {
      const employees = await client.fetchQuery(
        groupQueries.employees(),
      )

      expect(employees).toHaveLength(1)
      expect(employees[0].personnel_number).toBe(
        '001234',
      )

      expect(calls).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('keeps members of different groups in separate cache entries', async () => {
    const client = createTestQueryClient()
    const requestedIds: string[] = []

    server.use(
      http.get(
        '*/api/v1/groups/:id/members',
        ({ params }) => {
          const id = String(params.id)

          requestedIds.push(id)

          return HttpResponse.json([
            {
              id: Number(id) * 10,
              username: `user-${id}`,
              first_name: 'Test',
              last_name: id,
              is_active: true,
            },
          ])
        },
      ),
    )

    try {
      const [first, second] = await Promise.all([
        client.fetchQuery(groupQueries.members(1)),
        client.fetchQuery(groupQueries.members(2)),
      ])

      expect(requestedIds.sort()).toEqual(['1', '2'])

      expect(first[0].username).toBe('user-1')
      expect(second[0].username).toBe('user-2')

      expect(
        client.getQueryData(queryKeys.groups.members(1)),
      ).toEqual(first)

      expect(
        client.getQueryData(queryKeys.groups.members(2)),
      ).toEqual(second)
    } finally {
      client.clear()
    }
  })

  it('deduplicates concurrent employee requests', async () => {
    const client = createTestQueryClient()
    let calls = 0

    server.use(
      http.get('*/api/v1/employees', () => {
        calls += 1
        return HttpResponse.json([])
      }),
    )

    try {
      await Promise.all([
        client.fetchQuery(groupQueries.employees()),
        client.fetchQuery(groupQueries.employees()),
        client.fetchQuery(groupQueries.employees()),
      ])

      expect(calls).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('reuses fresh employees across sequential consumers', async () => {
    const client = createTestQueryClient()
    let calls = 0

    server.use(
      http.get('*/api/v1/employees', () => {
        calls += 1
        return HttpResponse.json([])
      }),
    )

    try {
      for (let index = 0; index < 5; index += 1) {
        await client.fetchQuery(
          groupQueries.employees(),
        )
      }

      expect(calls).toBe(1)

      console.info(
        'GROUPS_SHARED_EMPLOYEES_CACHE=SUCCESS',
      )
    } finally {
      client.clear()
    }
  })

  it('does not retry a failed members request', async () => {
    const client = createTestQueryClient()
    let calls = 0

    server.use(
      http.get(
        '*/api/v1/groups/1/members',
        () => {
          calls += 1

          return HttpResponse.json(
            { detail: 'Temporary server error' },
            { status: 503 },
          )
        },
      ),
    )

    try {
      await expect(
        client.fetchQuery(groupQueries.members(1)),
      ).rejects.toMatchObject({
        status: 503,
      })

      expect(calls).toBe(1)
    } finally {
      client.clear()
    }
  })
})
