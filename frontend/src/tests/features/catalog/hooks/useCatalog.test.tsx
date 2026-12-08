import { act, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { useCatalog } from '@/features/catalog/hooks/useCatalog'

function CatalogProbe() {
  const catalog = useCatalog()

  return (
    <div>
      <span data-testid="loading">
        {String(catalog.loading)}
      </span>

      <span data-testid="refreshing">
        {String(catalog.refreshing)}
      </span>

      <span data-testid="foods">
        {catalog.foods.length}
      </span>

      <span data-testid="sides">
        {catalog.sides.length}
      </span>

      <span data-testid="drinks">
        {catalog.drinks.length}
      </span>

      <span data-testid="categories">
        {catalog.categories.length}
      </span>

      <span data-testid="error">
        {catalog.error}
      </span>

      <button
        type="button"
        onClick={() => void catalog.refreshAll()}
      >
        Refresh
      </button>
    </div>
  )
}

function mockCatalog() {
  const requests = {
    foods: 0,
    sides: 0,
    drinks: 0,
    categories: 0,
  }

  server.use(
    http.get('*/api/v1/foods', () => {
      requests.foods += 1
      return HttpResponse.json([{ id: 1 }])
    }),

    http.get('*/api/v1/sides', () => {
      requests.sides += 1
      return HttpResponse.json([{ id: 2 }])
    }),

    http.get('*/api/v1/drinks', () => {
      requests.drinks += 1
      return HttpResponse.json([{ id: 3 }])
    }),

    http.get('*/api/v1/menu-categories', () => {
      requests.categories += 1
      return HttpResponse.json([{ id: 4 }])
    }),
  )

  return requests
}

async function waitForCatalog() {
  await waitFor(() => {
    expect(
      screen.getByTestId('loading'),
    ).toHaveTextContent('false')

    expect(
      screen.getByTestId('refreshing'),
    ).toHaveTextContent('false')
  })
}

describe('Shared catalog hook', () => {
  it('loads all four catalog resources', async () => {
    const requests = mockCatalog()

    renderWithQueryClient(<CatalogProbe />)

    await waitForCatalog()

    for (const kind of [
      'foods',
      'sides',
      'drinks',
      'categories',
    ]) {
      expect(
        screen.getByTestId(kind),
      ).toHaveTextContent('1')
    }

    expect(requests).toEqual({
      foods: 1,
      sides: 1,
      drinks: 1,
      categories: 1,
    })
  })

  it('stores all catalog resources in the shared cache', async () => {
    mockCatalog()

    const view = renderWithQueryClient(
      <CatalogProbe />,
    )

    await waitForCatalog()

    const keys = [
      queryKeys.catalog.foods,
      queryKeys.catalog.sides,
      queryKeys.catalog.drinks,
      queryKeys.catalog.categories,
    ]

    for (const key of keys) {
      expect(
        view.queryClient.getQueryData(key),
      ).toHaveLength(1)
    }
  })

  it('refreshes every catalog resource once', async () => {
    const requests = mockCatalog()

    renderWithQueryClient(<CatalogProbe />)

    await waitForCatalog()

    await act(async () => {
      screen.getByRole('button', {
        name: 'Refresh',
      }).click()
    })

    await waitFor(() => {
      expect(requests).toEqual({
        foods: 2,
        sides: 2,
        drinks: 2,
        categories: 2,
      })
    })

    await waitForCatalog()
  })

  it('preserves cached data during background refresh', async () => {
    mockCatalog()

    renderWithQueryClient(<CatalogProbe />)

    await waitForCatalog()

    let release!: () => void

    const pending = new Promise<void>(
      (resolve) => {
        release = resolve
      },
    )

    server.use(
      http.get('*/api/v1/foods', async () => {
        await pending
        return HttpResponse.json([
          { id: 1 },
          { id: 5 },
        ])
      }),
    )

    try {
      await act(async () => {
        screen.getByRole('button', {
          name: 'Refresh',
        }).click()
      })

      await waitFor(() => {
        expect(
          screen.getByTestId('refreshing'),
        ).toHaveTextContent('true')
      })

      expect(
        screen.getByTestId('loading'),
      ).toHaveTextContent('false')

      expect(
        screen.getByTestId('foods'),
      ).toHaveTextContent('1')

      release()

      await waitForCatalog()

      expect(
        screen.getByTestId('foods'),
      ).toHaveTextContent('2')
    } finally {
      release()
    }
  })

  it('preserves cached data when refresh fails', async () => {
    mockCatalog()

    renderWithQueryClient(<CatalogProbe />)

    await waitForCatalog()

    server.use(
      http.get('*/api/v1/foods', () =>
        HttpResponse.json(
          { detail: 'خطا در دریافت کاتالوگ' },
          { status: 503 },
        ),
      ),
    )

    await act(async () => {
      screen.getByRole('button', {
        name: 'Refresh',
      }).click()
    })

    await waitFor(() => {
      expect(
        screen.getByTestId('error'),
      ).toHaveTextContent(
        'خطا در دریافت کاتالوگ',
      )
    })

    expect(
      screen.getByTestId('foods'),
    ).toHaveTextContent('1')

    expect(
      screen.getByTestId('loading'),
    ).toHaveTextContent('false')
  })
})
