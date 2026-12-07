import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../app/queryKeys'

import {
  listGroups,
  listAssignablePermissions,
  listGroupAssignableEmployees,
  listGroupMembers,
} from './api'

export const groupQueries = {
  list: () =>
    queryOptions({
      queryKey: queryKeys.groups.list,

      queryFn: ({ signal }) =>
        listGroups(signal),

      staleTime: 0,
      gcTime: 5 * 60 * 1000,

      retry: false,

      refetchOnMount: 'always',
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),

  permissions: () =>
    queryOptions({
      queryKey: queryKeys.groups.permissions,

      queryFn: ({ signal }) =>
        listAssignablePermissions(signal),

      staleTime: 5 * 60 * 1000,
      gcTime: 5 * 60 * 1000,

      retry: false,

      refetchOnMount: true,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),

  employees: () =>
    queryOptions({
      queryKey: queryKeys.groups.employees,

      queryFn: ({ signal }) =>
        listGroupAssignableEmployees(signal),

      staleTime: 2 * 60 * 1000,
      gcTime: 5 * 60 * 1000,

      retry: false,

      refetchOnMount: true,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),

  members: (groupId: number) =>
    queryOptions({
      queryKey: queryKeys.groups.members(groupId),

      queryFn: ({ signal }) =>
        listGroupMembers(groupId, signal),

      staleTime: 0,
      gcTime: 5 * 60 * 1000,

      retry: false,

      refetchOnMount: 'always',
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),
}
