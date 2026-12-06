import { act, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { focusManager } from '@tanstack/react-query'

import {
  RESERVATIONS_CHANGED_EVENT,
} from '../../api/client'

import type { Page } from '../../app/navigation'
import { server } from '../../test/server'
import {
  renderWithQueryClient,
} from '../../test/queryClient'

import { useWalletSummary } from './useWalletSummary'

function WalletProbe({
  page = 'week',
}: {
  page?: Page
}) {
  const {
    wallet,
    walletError,
    walletLoading,
  } = useWalletSummary(page)

  if (walletError) return <span>Unavailable</span>
  if (walletLoading) return <span>Loading</span>

  return (
    <div>
      <span data-testid="wallet-amount">
        {wallet?.spent_toman}
      </span>

      <span data-testid="wallet-month">
        {wallet?.month}
      </span>
    </div>
  )
}

async function notifyReservationChanged() {
  await act(async () => {
    window.dispatchEvent(
      new Event(RESERVATIONS_CHANGED_EVENT),
    )
  })
}

describe('Wallet query integration', () => {
  it('loads wallet data from the server', async () => {
    server.use(
      http.get(
        '*/api/v1/reservations/wallet-summary',
        () => HttpResponse.json({
          month: '1405-09',
          spent_toman: 120000,
          reservation_count: 2,
        }),
      ),
    )

    renderWithQueryClient(<WalletProbe />)

    expect(
      await screen.findByTestId('wallet-amount'),
    ).toHaveTextContent('120000')

    expect(
      screen.getByTestId('wallet-month'),
    ).toHaveTextContent('1405-09')
  })

  it('refreshes exactly once after a reservation event', async () => {
    let requests = 0
    let spent = 120000

    server.use(
      http.get(
        '*/api/v1/reservations/wallet-summary',
        () => {
          requests += 1

          return HttpResponse.json({
            month: '1405-09',
            spent_toman: spent,
            reservation_count: 1,
          })
        },
      ),
    )

    renderWithQueryClient(<WalletProbe />)

    await screen.findByTestId('wallet-amount')

    expect(requests).toBe(1)

    spent = 240000

    await notifyReservationChanged()

    await waitFor(() => {
      expect(
        screen.getByTestId('wallet-amount'),
      ).toHaveTextContent('240000')
    })

    expect(requests).toBe(2)
  })

  it('hides an outdated balance after a refresh failure', async () => {
    let fail = false

    server.use(
      http.get(
        '*/api/v1/reservations/wallet-summary',
        () => fail
          ? HttpResponse.json(
              { detail: 'Temporary error' },
              { status: 503 },
            )
          : HttpResponse.json({
              month: '1405-09',
              spent_toman: 120000,
              reservation_count: 1,
            }),
      ),
    )

    renderWithQueryClient(<WalletProbe />)

    await screen.findByTestId('wallet-amount')

    fail = true

    await notifyReservationChanged()

    expect(
      await screen.findByText('Unavailable'),
    ).toBeInTheDocument()

    expect(
      screen.queryByTestId('wallet-amount'),
    ).not.toBeInTheDocument()

    fail = false

    await notifyReservationChanged()

    expect(
      await screen.findByTestId('wallet-amount'),
    ).toHaveTextContent('120000')
  })

  it('shows the new month and balance after refresh', async () => {
    let month = '1405-09'
    let spent = 500000

    server.use(
      http.get(
        '*/api/v1/reservations/wallet-summary',
        () => HttpResponse.json({
          month,
          spent_toman: spent,
          reservation_count: spent > 0 ? 1 : 0,
        }),
      ),
    )

    renderWithQueryClient(<WalletProbe />)

    await screen.findByTestId('wallet-month')

    month = '1405-10'
    spent = 0

    await notifyReservationChanged()

    await waitFor(() => {
      expect(
        screen.getByTestId('wallet-month'),
      ).toHaveTextContent('1405-10')

      expect(
        screen.getByTestId('wallet-amount'),
      ).toHaveTextContent('0')
    })
  })
})

describe('Wallet request race safety', () => {
  it('restarts an unfinished initial request after a reservation changes', async () => {
    let requests = 0

    let releaseFirst!: () => void

    const firstResponse = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    server.use(
      http.get(
        '*/api/v1/reservations/wallet-summary',
        async () => {
          requests += 1

          if (requests === 1) {
            await firstResponse

            return HttpResponse.json({
              month: '1405-09',
              spent_toman: 100000,
              reservation_count: 1,
            })
          }

          return HttpResponse.json({
            month: '1405-09',
            spent_toman: 250000,
            reservation_count: 2,
          })
        },
      ),
    )

    try {
      renderWithQueryClient(<WalletProbe />)

      await waitFor(() => {
        expect(requests).toBe(1)
      })

      await notifyReservationChanged()

      expect(
        await screen.findByTestId('wallet-amount'),
      ).toHaveTextContent('250000')

      expect(requests).toBe(2)

      await act(async () => {
        releaseFirst()
        await firstResponse
      })

      expect(
        screen.getByTestId('wallet-amount'),
      ).toHaveTextContent('250000')
    } finally {
      releaseFirst()
    }
  })
})

describe('Wallet query lifecycle', () => {
  it('refreshes the wallet after five minutes', async () => {
    let requests = 0

    server.use(
      http.get(
        '*/api/v1/reservations/wallet-summary',
        () => {
          requests += 1

          return HttpResponse.json({
            month: '1405-09',
            spent_toman: requests * 100000,
            reservation_count: requests,
          })
        },
      ),
    )

    vi.useFakeTimers()

    const view = renderWithQueryClient(<WalletProbe />)

    try {
      await vi.waitFor(() => {
        expect(
          screen.getByTestId('wallet-amount'),
        ).toHaveTextContent('100000')
      })

      expect(requests).toBe(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(299000)
      })

      expect(requests).toBe(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000)
      })

      await vi.waitFor(() => {
        expect(
          screen.getByTestId('wallet-amount'),
        ).toHaveTextContent('200000')
      })

      expect(requests).toBe(2)
    } finally {
      view.unmount()
      view.queryClient.clear()
      vi.useRealTimers()
    }
  })

  it('refreshes stale wallet data when focus returns', async () => {
    let requests = 0

    server.use(
      http.get(
        '*/api/v1/reservations/wallet-summary',
        () => {
          requests += 1

          return HttpResponse.json({
            month: '1405-09',
            spent_toman: requests * 100000,
            reservation_count: requests,
          })
        },
      ),
    )

    focusManager.setFocused(true)

    const view = renderWithQueryClient(<WalletProbe />)

    try {
      expect(
        await screen.findByTestId('wallet-amount'),
      ).toHaveTextContent('100000')

      expect(requests).toBe(1)

      await act(async () => {
        focusManager.setFocused(false)
      })

      expect(requests).toBe(1)

      await act(async () => {
        focusManager.setFocused(true)
      })

      await waitFor(() => {
        expect(
          screen.getByTestId('wallet-amount'),
        ).toHaveTextContent('200000')
      })

      expect(requests).toBe(2)
    } finally {
      view.unmount()
      view.queryClient.clear()
      focusManager.setFocused(undefined)
    }
  })
})
