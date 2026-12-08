import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { walletQuery } from '@/features/reservations/walletQuery'

describe('Wallet query policy', () => {
  it('uses the private wallet cache key', () => {
    expect(walletQuery().queryKey).toEqual(
      queryKeys.reservations.wallet,
    )
  })

  it('always treats wallet data as stale', () => {
    expect(walletQuery().staleTime).toBe(0)
  })

  it('does not retry failed requests automatically', () => {
    expect(walletQuery().retry).toBe(false)
  })

  it('refreshes every five minutes for month rollover', () => {
    expect(walletQuery().refetchInterval).toBe(
      300000,
    )
  })

  it('delegates browser focus refresh to the wallet lifecycle hook', () => {
    expect(
      walletQuery().refetchOnWindowFocus,
    ).toBe(false)
  })

  it('refreshes after reconnecting to the network', () => {
    expect(
      walletQuery().refetchOnReconnect,
    ).toBe(true)
  })
})
