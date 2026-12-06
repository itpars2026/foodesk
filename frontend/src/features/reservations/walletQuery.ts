import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api/client'
import { queryKeys } from '../../app/queryKeys'

export type WalletSummary = {
  month: string
  spent_toman: number
  reservation_count: number
}

export const walletQuery = () =>
  queryOptions({
    queryKey: queryKeys.reservations.wallet,

    queryFn: ({ signal }) =>
      api<WalletSummary>(
        '/reservations/wallet-summary',
        { signal },
      ),

    staleTime: 0,

    retry: false,

    refetchOnWindowFocus: false,
    refetchOnReconnect: true,

    refetchInterval: 5 * 60 * 1000,

    refetchIntervalInBackground: true,
  })
