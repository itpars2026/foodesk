import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { useGroups } from '@/features/groups/hooks/useGroups'

const group = {
  id: 2,
  name: 'FoodOperator',
  permissions: [10],
  is_system: false,
}

const permission = {
  id: 10,
  app_label: 'food',
  codename: 'add_food',
  name: 'Can add food',
}

function GroupsProbe() {
  const groups = useGroups()

  return (
    <div>
      <span data-testid="loading">
        {String(groups.loading)}
      </span>

      <span data-testid="refreshing">
        {String(groups.refreshing)}
      </span>

      <span data-testid="ready">
        {String(groups.ready)}
      </span>

      <span data-testid="groups">
        {groups.groups.length}
      </span>

      <span data-testid="permissions">
        {groups.permissions.length}
      </span>

      <span data-testid="error">
        {groups.error}
      </span>

      <button
        type="button"
        onClick={() => void groups.refreshAll()}
      >
        Refresh
      </button>
    </div>
  )
}

function setupGroups() {
  const requests = {
    groups: 0,
    permissions: 0,
    employees: 0,
    members: 0,
  }

  server.use(
    http.get('*/api/v1/groups', () => {
      requests.groups += 1
      return HttpResponse.json([group])
    }),

    http.get('*/api/v1/permissions', () => {
      requests.permissions += 1
      return HttpResponse.json([permission])
    }),

    http.get('*/api/v1/employees', () => {
      requests.employees += 1
      return HttpResponse.json([])
    }),

    http.get('*/api/v1/groups/:id/members', () => {
      requests.members += 1
      return HttpResponse.json([])
    }),
  )

  return requests
}

async function waitForReady() {
  await waitFor(() => {
    expect(
      screen.getByTestId('ready'),
    ).toHaveTextContent('true')

    expect(
      screen.getByTestId('refreshing'),
    ).toHaveTextContent('false')
  })
}

describe('Shared groups hook', () => {
  it('loads groups and permissions into shared cache', async () => {
    const requests = setupGroups()

    const view = renderWithQueryClient(
      <GroupsProbe />,
    )

    await waitForReady()

    expect(
      view.queryClient.getQueryData(
        queryKeys.groups.list,
      ),
    ).toEqual([group])

    expect(
      view.queryClient.getQueryData(
        queryKeys.groups.permissions,
      ),
    ).toEqual([permission])

    expect(requests).toEqual({
      groups: 1,
      permissions: 1,
      employees: 0,
      members: 0,
    })
  })

  it('refreshes only groups and permissions', async () => {
    const requests = setupGroups()
    const user = userEvent.setup()

    renderWithQueryClient(<GroupsProbe />)

    await waitForReady()

    await user.click(
      screen.getByRole('button', {
        name: 'Refresh',
      }),
    )

    await waitFor(() => {
      expect(requests).toEqual({
        groups: 2,
        permissions: 2,
        employees: 0,
        members: 0,
      })
    })

    await waitForReady()
  })

  it('preserves groups while a background request is pending', async () => {
    setupGroups()

    const user = userEvent.setup()

    renderWithQueryClient(<GroupsProbe />)

    await waitForReady()

    let release!: () => void

    const pending = new Promise<void>(
      (resolve) => {
        release = resolve
      },
    )

    server.use(
      http.get('*/api/v1/groups', async () => {
        await pending

        return HttpResponse.json([
          group,
          {
            ...group,
            id: 3,
            name: 'FoodEditor',
          },
        ])
      }),
    )

    try {
      await user.click(
        screen.getByRole('button', {
          name: 'Refresh',
        }),
      )

      await waitFor(() => {
        expect(
          screen.getByTestId('refreshing'),
        ).toHaveTextContent('true')
      })

      expect(
        screen.getByTestId('loading'),
      ).toHaveTextContent('false')

      expect(
        screen.getByTestId('groups'),
      ).toHaveTextContent('1')

      release()

      await waitForReady()

      expect(
        screen.getByTestId('groups'),
      ).toHaveTextContent('2')
    } finally {
      release()
    }
  })

  it('preserves cached data but reports failed refreshes', async () => {
    setupGroups()

    const user = userEvent.setup()

    renderWithQueryClient(<GroupsProbe />)

    await waitForReady()

    server.use(
      http.get('*/api/v1/groups', () =>
        HttpResponse.json(
          {
            detail: 'دریافت گروه‌ها ناموفق بود',
          },
          {
            status: 503,
          },
        ),
      ),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'Refresh',
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByTestId('error'),
      ).toHaveTextContent(
        'دریافت گروه‌ها ناموفق بود',
      )
    })

    expect(
      screen.getByTestId('groups'),
    ).toHaveTextContent('1')

    expect(
      screen.getByTestId('loading'),
    ).toHaveTextContent('false')

    expect(
      screen.getByTestId('ready'),
    ).toHaveTextContent('false')
  })
})
