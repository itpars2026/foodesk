import { act, screen, waitFor } from '@testing-library/react'
import { useQuery } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { catalogQueries } from '@/features/catalog/queries'
import { invalidateCatalogUpdate } from '@/features/catalog/invalidation'

const oldFood = {
  id: 1,
  name: 'غذای آزمایشی',
  price: 100000,
  container_price: 10000,
  total_price: 110000,
  image: null,
  image_data: {
    url: '/static/images/defaults/default-food.webp',
    alt: 'تصویر غذا',
  },
}

const newFood = {
  ...oldFood,
  price: 150000,
  total_price: 160000,
}

function CatalogRaceProbe() {
  const query = useQuery(catalogQueries.foods())

  return (
    <span data-testid="food-price">
      {query.data?.[0]?.price ?? 'loading'}
    </span>
  )
}

describe('Catalog stale response protection', () => {
  it('does not replace fresh cache with a late pre-mutation response', async () => {
    let calls = 0
    let release!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.get('*/api/v1/foods', async () => {
        calls += 1

        if (calls === 1) {
          return HttpResponse.json([oldFood])
        }

        if (calls === 2) {
          await pending
          return HttpResponse.json([oldFood])
        }

        return HttpResponse.json([newFood])
      }),
    )

    const view = renderWithQueryClient(
      <CatalogRaceProbe />,
    )

    try {
      await waitFor(() => {
        expect(
          screen.getByTestId('food-price'),
        ).toHaveTextContent('100000')
      })

      await act(async () => {
        void view.queryClient.refetchQueries({
          queryKey: queryKeys.catalog.foods,
          exact: true,
        })
      })

      await waitFor(() => {
        expect(calls).toBe(2)
      })

      await act(async () => {
        await invalidateCatalogUpdate(
          view.queryClient,
          'foods',
        )
      })

      await waitFor(() => {
        expect(
          screen.getByTestId('food-price'),
        ).toHaveTextContent('150000')
      })

      expect(calls).toBe(3)

      await act(async () => {
        release()

        await new Promise<void>((resolve) => {
          setTimeout(resolve, 100)
        })
      })

      expect(
        view.queryClient.getQueryData(
          queryKeys.catalog.foods,
        ),
      ).toEqual([newFood])

      expect(
        screen.getByTestId('food-price'),
      ).toHaveTextContent('150000')

      expect(calls).toBe(3)

      console.info(
        'CATALOG_STALE_RESPONSE_REJECTED=SUCCESS',
      )
    } finally {
      release()
      view.unmount()
      view.queryClient.clear()
    }
  })
})
