import { act } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { useGroupMutations } from '@/features/groups/mutations'

const base = '*/api/v1'

const group = {
  id: 2,
  name: 'FoodOperator',
  permissions: [10],
  is_system: false,
}

function setupMutations() {
  let current!: ReturnType<typeof useGroupMutations>

  function Probe() {
    current = useGroupMutations()
    return null
  }

  const view = renderWithQueryClient(<Probe />)

  return {
    ...view,
    get mutations() {
      return current
    },
  }
}

describe('Group mutations HTTP contracts', () => {
  it('creates a group using the existing JSON contract', async () => {
    let payload: unknown

    server.use(
      http.post(`${base}/groups`, async ({ request }) => {
        payload = await request.json()

        return HttpResponse.json(group, {
          status: 201,
        })
      }),
    )

    const view = setupMutations()

    await act(async () => {
      await view.mutations.create.mutateAsync({
        name: group.name,
        permissions: [10],
      })
    })

    expect(payload).toEqual({
      name: 'FoodOperator',
      permissions: [10],
    })
  })

  it('updates a group using PATCH', async () => {
    let payload: unknown

    server.use(
      http.patch(`${base}/groups/2`, async ({ request }) => {
        payload = await request.json()

        return HttpResponse.json({
          ...group,
          name: 'FoodEditor',
        })
      }),
    )

    const view = setupMutations()

    await act(async () => {
      await view.mutations.update.mutateAsync({
        groupId: 2,
        payload: {
          name: 'FoodEditor',
        },
      })
    })

    expect(payload).toEqual({
      name: 'FoodEditor',
    })
  })

  it('deletes a group using its numeric ID', async () => {
    let calls = 0

    server.use(
      http.delete(`${base}/groups/2`, () => {
        calls += 1
        return new HttpResponse(null, { status: 204 })
      }),
    )

    const view = setupMutations()

    view.queryClient.setQueryData(
      queryKeys.groups.members(2),
      [],
    )

    await act(async () => {
      await view.mutations.remove.mutateAsync(2)
    })

    expect(calls).toBe(1)

    expect(
      view.queryClient.getQueryState(
        queryKeys.groups.members(2),
      ),
    ).toBeUndefined()
  })

  it('adds a member using the numeric user ID', async () => {
    let payload: unknown

    server.use(
      http.post(
        `${base}/groups/2/members`,
        async ({ request }) => {
          payload = await request.json()

          return HttpResponse.json({
            group_id: 2,
            user_id: 42,
            added: true,
          })
        },
      ),
    )

    const view = setupMutations()

    await act(async () => {
      await view.mutations.addMember.mutateAsync({
        groupId: 2,
        userId: 42,
      })
    })

    expect(payload).toEqual({
      user_id: 42,
    })
  })

  it('removes a member using group and user IDs', async () => {
    let calls = 0

    server.use(
      http.delete(
        `${base}/groups/2/members/42`,
        () => {
          calls += 1
          return new HttpResponse(null, { status: 204 })
        },
      ),
    )

    const view = setupMutations()

    await act(async () => {
      await view.mutations.removeMember.mutateAsync({
        groupId: 2,
        userId: 42,
      })
    })

    expect(calls).toBe(1)
  })
})

describe('Group mutation lifecycle safety', () => {
  it('does not retry or invalidate after a failed mutation', async () => {
    let calls = 0

    server.use(
      http.post(`${base}/groups`, () => {
        calls += 1

        return HttpResponse.json(
          { detail: 'Temporary server error' },
          { status: 503 },
        )
      }),
    )

    const view = setupMutations()

    view.queryClient.setQueryDefaults(
      queryKeys.groups.list,
      {
        gcTime: Infinity,
      },
    )

    view.queryClient.setQueryData(
      queryKeys.groups.list,
      [group],
    )

    expect(
      view.queryClient.getQueryState(
        queryKeys.groups.list,
      )?.isInvalidated,
    ).toBe(false)

    await act(async () => {
      await expect(
        view.mutations.create.mutateAsync({
          name: 'NewGroup',
          permissions: [],
        }),
      ).rejects.toMatchObject({
        status: 503,
      })
    })

    expect(calls).toBe(1)

    expect(
      view.queryClient.getQueryData(
        queryKeys.groups.list,
      ),
    ).toEqual([group])

    expect(
      view.queryClient.getQueryState(
        queryKeys.groups.list,
      )?.isInvalidated,
    ).toBe(false)

    console.info(
      'GROUP_FAILED_MUTATION_CACHE_PRESERVED=SUCCESS',
    )
  })

  it('does not send a mutation after session closure', async () => {
    let calls = 0

    server.use(
      http.post(`${base}/groups`, () => {
        calls += 1
        return HttpResponse.json(group)
      }),
    )

    const view = setupMutations()

    view.mutationScope.close()

    await act(async () => {
      await expect(
        view.mutations.create.mutateAsync({
          name: 'NewGroup',
          permissions: [],
        }),
      ).rejects.toMatchObject({
        name: 'AbortError',
      })
    })

    expect(calls).toBe(0)

    console.info(
      'GROUP_MUTATION_CLOSED_SESSION_BLOCKED=SUCCESS',
    )
  })
})
