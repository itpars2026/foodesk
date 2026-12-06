import { useEffect, useRef } from 'react'

import {
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'


import type { Page } from '../../app/navigation'
import { queryKeys } from '../../app/queryKeys'
import { invalidateFresh } from '../../app/queryInvalidation'
import { walletQuery } from './walletQuery'

export function useWalletSummary(page: Page) {
  const queryClient = useQueryClient()

  const query = useQuery(walletQuery())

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
