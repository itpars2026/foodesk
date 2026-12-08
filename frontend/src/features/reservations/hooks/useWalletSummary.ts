import { useEffect, useRef } from 'react'

import {
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'


import type { Page } from '@/app/navigation'
import { queryKeys } from '@/app/queryKeys'
import { invalidateFresh } from '@/app/queryInvalidation'
import { walletQuery } from '@/features/reservations/walletQuery'

export function useWalletSummary(page: Page) {
  const queryClient = useQueryClient()

  const query = useQuery(walletQuery())

  useEffect(() => {
    function refreshWallet() {
      void queryClient.refetchQueries(
        {
          queryKey: queryKeys.reservations.wallet,
          exact: true,
          type: 'active',
        },
        {
          cancelRefetch: false,
        },
      )
    }

    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') {
        refreshWallet()
      }
    }

    window.addEventListener('focus', refreshWallet)

    document.addEventListener(
      'visibilitychange',
      refreshWhenVisible,
    )

    return () => {
      window.removeEventListener(
        'focus',
        refreshWallet,
      )

      document.removeEventListener(
        'visibilitychange',
        refreshWhenVisible,
      )
    }
  }, [queryClient])

  const previousPage = useRef(page)

  useEffect(() => {
    if (previousPage.current === page) {
      return
    }

    previousPage.current = page

    void invalidateFresh(queryClient, queryKeys.reservations.wallet, true)
  }, [page, queryClient])


  return {
    wallet: query.isError
      ? null
      : query.data ?? null,

    walletError: query.isError,

    walletLoading: query.isPending,
  }
}
