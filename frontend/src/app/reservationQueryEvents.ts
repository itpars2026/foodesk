import { useEffect } from 'react'
import type { QueryClient } from '@tanstack/react-query'

import {
  RESERVATIONS_CHANGED_EVENT,
} from '../api/client'

import { invalidateFresh } from './queryInvalidation'
import { queryKeys } from './queryKeys'

export async function invalidateReservationQueries(
  client: QueryClient,
): Promise<void> {
  await Promise.all([
    invalidateFresh(
      client,
      queryKeys.reservations.weeklyRoot,
    ),

    invalidateFresh(
      client,
      queryKeys.reservations.holidaysRoot,
    ),

    invalidateFresh(
      client,
      queryKeys.reservations.wallet,
      true,
    ),

    invalidateFresh(
      client,
      queryKeys.reports.buildingsRoot,
    ),

    invalidateFresh(
      client,
      queryKeys.reservations.history,
    ),
  ])
}

export function useReservationQueryEvents(
  client: QueryClient,
): void {
  useEffect(() => {
    function handleChange() {
      void invalidateReservationQueries(client)
    }

    window.addEventListener(
      RESERVATIONS_CHANGED_EVENT,
      handleChange,
    )

    return () => {
      window.removeEventListener(
        RESERVATIONS_CHANGED_EVENT,
        handleChange,
      )
    }
  }, [client])
}
