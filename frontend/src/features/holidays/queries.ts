import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api/client'
import { queryKeys } from '../../app/queryKeys'

import type {
  HolidayFilter,
  HolidayPage,
  HolidayPreview,
  HolidayCancelPreview,
} from './types'

export const holidayQueries = {
  list: (status: HolidayFilter, page: number) =>
    queryOptions({
      queryKey: queryKeys.holidays.list(status, page),

      queryFn: ({ signal }) =>
        api<HolidayPage>(
          `/menus/holidays?status=${status}&page=${page}`,
          { signal },
        ),

      staleTime: 0,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),

  preview: (date: string) =>
    queryOptions({
      queryKey: queryKeys.holidays.preview(date),

      queryFn: ({ signal }) =>
        api<HolidayPreview>(
          `/menus/holidays/preview?date=${encodeURIComponent(date)}`,
          { signal },
        ),

      staleTime: 0,
      retry: false,
    }),

  cancelPreview: (id: number) =>
    queryOptions({
      queryKey: queryKeys.holidays.cancelPreview(id),

      queryFn: ({ signal }) =>
        api<HolidayCancelPreview>(
          `/menus/holidays/${id}/cancel-preview`,
          { signal },
        ),

      staleTime: 0,
      retry: false,
    }),
}
