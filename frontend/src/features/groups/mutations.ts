import {
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import { queryKeys } from '../../app/queryKeys'

import {
  useSessionMutationScope,
} from '../../app/sessionMutationScope'

import {
  createGroup,
  updateGroup,
  deleteGroup,
  addGroupMember,
  removeGroupMember,
} from './api'

import type { GroupPayload } from './api'

import {
  invalidateGroupList,
  invalidateGroupDeletion,
  invalidateGroupMembership,
} from './invalidation'

export type GroupUpdateInput = {
  groupId: number
  payload: Partial<GroupPayload>
}

export type GroupMembershipInput = {
  groupId: number
  userId: number
}

export const groupMutationKeys = {
  all: [
    ...queryKeys.groups.all,
    'mutations',
  ] as const,

  create: [
    ...queryKeys.groups.all,
    'mutations',
    'create',
  ] as const,

  update: [
    ...queryKeys.groups.all,
    'mutations',
    'update',
  ] as const,

  delete: [
    ...queryKeys.groups.all,
    'mutations',
    'delete',
  ] as const,

  addMember: [
    ...queryKeys.groups.all,
    'mutations',
    'add-member',
  ] as const,

  removeMember: [
    ...queryKeys.groups.all,
    'mutations',
    'remove-member',
  ] as const,
}

export function useGroupMutations() {
  const client = useQueryClient()
  const scope = useSessionMutationScope()

  const create = useMutation({
    mutationKey: groupMutationKeys.create,

    mutationFn: (payload: GroupPayload) =>
      scope.run((signal) =>
        createGroup(payload, signal),
      ),

    onSuccess: async () => {
      if (!scope.isActive()) return

      await invalidateGroupList(client)
    },

    retry: false,
    networkMode: 'always',
  })

  const update = useMutation({
    mutationKey: groupMutationKeys.update,

    mutationFn: ({
      groupId,
      payload,
    }: GroupUpdateInput) =>
      scope.run((signal) =>
        updateGroup(groupId, payload, signal),
      ),

    onSuccess: async () => {
      if (!scope.isActive()) return

      await invalidateGroupList(client)
    },

    retry: false,
    networkMode: 'always',
  })

  const remove = useMutation({
    mutationKey: groupMutationKeys.delete,

    mutationFn: (groupId: number) =>
      scope.run((signal) =>
        deleteGroup(groupId, signal),
      ),

    onSuccess: async (_data, groupId) => {
      if (!scope.isActive()) return

      await invalidateGroupDeletion(
        client,
        groupId,
      )
    },

    retry: false,
    networkMode: 'always',
  })

  const addMember = useMutation({
    mutationKey: groupMutationKeys.addMember,

    mutationFn: ({
      groupId,
      userId,
    }: GroupMembershipInput) =>
      scope.run((signal) =>
        addGroupMember(groupId, userId, signal),
      ),

    onSuccess: async (_data, { groupId }) => {
      if (!scope.isActive()) return

      await invalidateGroupMembership(
        client,
        groupId,
      )
    },

    retry: false,
    networkMode: 'always',
  })

  const removeMember = useMutation({
    mutationKey: groupMutationKeys.removeMember,

    mutationFn: ({
      groupId,
      userId,
    }: GroupMembershipInput) =>
      scope.run((signal) =>
        removeGroupMember(groupId, userId, signal),
      ),

    onSuccess: async (_data, { groupId }) => {
      if (!scope.isActive()) return

      await invalidateGroupMembership(
        client,
        groupId,
      )
    },

    retry: false,
    networkMode: 'always',
  })

  return {
    create,
    update,
    remove,
    addMember,
    removeMember,
  }
}
