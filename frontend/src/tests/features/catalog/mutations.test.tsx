import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { useCatalogMutations } from '@/features/catalog/mutations'

const sidePayload = {
  name: 'پیش‌غذای جدید',
  price: 25000,
}

const foodPayload = {
  name: 'غذای ویرایش‌شده',
  price: 125000,
  container_price: 10000,
}

const menuPayload = {
  date: '2026-12-12',
  food: 1,
  category: 2,
}

function MutationProbe() {
  const mutations = useCatalogMutations()

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          mutations.create.mutate({
            kind: 'sides',
            body: JSON.stringify(sidePayload),
          })
        }}
      >
        Create side
      </button>

      <button
        type="button"
        onClick={() => {
          mutations.update.mutate({
            kind: 'foods',
            id: 1,
            body: JSON.stringify(foodPayload),
          })
        }}
      >
        Update food
      </button>

      <button
        type="button"
        onClick={() => {
          mutations.createMenu.mutate(menuPayload)
        }}
      >
        Create menu
      </button>

      <span data-testid="create-status">
        {mutations.create.status}
      </span>

      <span data-testid="update-status">
        {mutations.update.status}
      </span>

      <span data-testid="menu-status">
        {mutations.createMenu.status}
      </span>
    </div>
  )
}

describe('Catalog mutations', () => {
  it('creates a side with the expected JSON payload', async () => {
    let calls = 0
    let payload: unknown

    server.use(
      http.post('*/api/v1/sides', async ({ request }) => {
        calls += 1
        payload = await request.json()

        return HttpResponse.json(
          { id: 10, ...sidePayload },
          { status: 201 },
        )
      }),
    )

    const user = userEvent.setup()

    renderWithQueryClient(<MutationProbe />)

    await user.click(
      screen.getByRole('button', {
        name: 'Create side',
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByTestId('create-status'),
      ).toHaveTextContent('success')
    })

    expect(calls).toBe(1)
    expect(payload).toEqual(sidePayload)
  })

  it('updates a food with the expected PATCH payload', async () => {
    let calls = 0
    let payload: unknown

    server.use(
      http.patch('*/api/v1/foods/1', async ({ request }) => {
        calls += 1
        payload = await request.json()

        return HttpResponse.json({
          id: 1,
          ...foodPayload,
        })
      }),
    )

    const user = userEvent.setup()

    renderWithQueryClient(<MutationProbe />)

    await user.click(
      screen.getByRole('button', {
        name: 'Update food',
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByTestId('update-status'),
      ).toHaveTextContent('success')
    })

    expect(calls).toBe(1)
    expect(payload).toEqual(foodPayload)
  })

  it('creates a menu using date, food and category', async () => {
    let calls = 0
    let payload: unknown

    server.use(
      http.post('*/api/v1/menus', async ({ request }) => {
        calls += 1
        payload = await request.json()

        return HttpResponse.json(
          { id: 50, ...menuPayload },
          { status: 201 },
        )
      }),
    )

    const user = userEvent.setup()

    renderWithQueryClient(<MutationProbe />)

    await user.click(
      screen.getByRole('button', {
        name: 'Create menu',
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByTestId('menu-status'),
      ).toHaveTextContent('success')
    })

    expect(calls).toBe(1)
    expect(payload).toEqual(menuPayload)
  })

  it('does not retry or invalidate cache after a failed mutation', async () => {
    let calls = 0

    server.use(
      http.post('*/api/v1/sides', () => {
        calls += 1

        return HttpResponse.json(
          { detail: 'Temporary server error' },
          { status: 503 },
        )
      }),
    )

    const user = userEvent.setup()

    const view = renderWithQueryClient(
      <MutationProbe />,
    )

    view.queryClient.setQueryDefaults(
      queryKeys.catalog.sides,
      { gcTime: Infinity },
    )

    view.queryClient.setQueryData(
      queryKeys.catalog.sides,
      [],
    )

    await user.click(
      screen.getByRole('button', {
        name: 'Create side',
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByTestId('create-status'),
      ).toHaveTextContent('error')
    })

    expect(calls).toBe(1)

    expect(
      view.queryClient.getQueryState(
        queryKeys.catalog.sides,
      )?.isInvalidated,
    ).toBe(false)

    view.queryClient.clear()
  })

  it('does not send mutations after session closure', async () => {
    let calls = 0

    server.use(
      http.post('*/api/v1/sides', () => {
        calls += 1
        return HttpResponse.json({ id: 10 })
      }),
    )

    const user = userEvent.setup()

    const view = renderWithQueryClient(
      <MutationProbe />,
    )

    view.mutationScope.close()

    await user.click(
      screen.getByRole('button', {
        name: 'Create side',
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByTestId('create-status'),
      ).toHaveTextContent('error')
    })

    expect(calls).toBe(0)
  })

  it('invalidates the affected cache after successful creation', async () => {
    server.use(
      http.post('*/api/v1/sides', () =>
        HttpResponse.json(
          { id: 10, ...sidePayload },
          { status: 201 },
        ),
      ),
    )

    const user = userEvent.setup()

    const view = renderWithQueryClient(
      <MutationProbe />,
    )

    for (const key of [
      queryKeys.catalog.sides,
      queryKeys.catalog.foods,
    ]) {
      view.queryClient.setQueryDefaults(
        key,
        { gcTime: Infinity },
      )

      view.queryClient.setQueryData(key, [])
    }

    await user.click(
      screen.getByRole('button', {
        name: 'Create side',
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByTestId('create-status'),
      ).toHaveTextContent('success')
    })

    expect(
      view.queryClient.getQueryState(
        queryKeys.catalog.sides,
      )?.isInvalidated,
    ).toBe(true)

    expect(
      view.queryClient.getQueryState(
        queryKeys.catalog.foods,
      )?.isInvalidated,
    ).toBe(false)

    view.queryClient.clear()
  })
})
