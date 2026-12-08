import {
  act,
  screen,
  waitFor,
} from '@testing-library/react'

import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'
import { useWalletSummary } from '@/features/reservations/hooks/useWalletSummary'

const endpoint = '*/api/v1/reservations/wallet-summary'

function Probe() {
  const { wallet } = useWalletSummary('week')

  return (
    <span data-testid="wallet-spent">
      {wallet?.spent_toman ?? 'loading'}
    </span>
  )
}

async function expectSpent(amount: number) {
  await waitFor(() => {
    expect(
      screen.getByTestId('wallet-spent'),
    ).toHaveTextContent(
      new RegExp(`^${amount}$`),
    )
  })
}

describe('Wallet browser visibility lifecycle', () => {
  it('refreshes when visible and deduplicates simultaneous focus events', async () => {
    let requests = 0
    let amount = 100_000

    let release!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    const visibility = vi.spyOn(
      document,
      'visibilityState',
      'get',
    )

    visibility.mockReturnValue('visible')

    server.use(
      http.get(endpoint, async () => {
        requests += 1

        if (requests > 1) {
          await pending
        }

        return HttpResponse.json({
          month: '1405-09',
          spent_toman: amount,
          reservation_count: 2,
        })
      }),
    )

    try {
      renderWithQueryClient(<Probe />)

      await expectSpent(100_000)

      visibility.mockReturnValue('hidden')

      await act(async () => {
        document.dispatchEvent(
          new Event('visibilitychange'),
        )
      })

      expect(requests).toBe(1)

      amount = 200_000

      visibility.mockReturnValue('visible')

      await act(async () => {
        document.dispatchEvent(
          new Event('visibilitychange'),
        )
      })

      await waitFor(() => {
        expect(requests).toBe(2)
      })

      await act(async () => {
        window.dispatchEvent(new Event('focus'))

        document.dispatchEvent(
          new Event('visibilitychange'),
        )
      })

      release()

      await expectSpent(200_000)

      expect(requests).toBe(2)
    } finally {
      release()
      visibility.mockRestore()
    }
  })
})
