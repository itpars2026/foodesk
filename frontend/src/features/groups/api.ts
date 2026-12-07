import { api } from '../../api/client'

export type ManagedGroup = {
  id: number
  name: string
  permissions: number[]
  is_system: boolean
}

export type AssignablePermission = {
  id: number
  app_label: string
  codename: string
  name: string
}

export type GroupMember = {
  id: number
  username: string
  first_name: string
  last_name: string
  is_active: boolean
}

export type GroupAssignableEmployee = {
  id: number
  personnel_number: string
  first_name: string
  last_name: string
  is_active: boolean
}

export function listGroupAssignableEmployees(
  signal?: AbortSignal,
): Promise<GroupAssignableEmployee[]> {
  return api<GroupAssignableEmployee[]>('/employees', { signal })
}

export type GroupPayload = {
  name: string
  permissions: number[]
}

export function listGroups(
  signal?: AbortSignal,
): Promise<ManagedGroup[]> {
  return api<ManagedGroup[]>('/groups', { signal })
}

export function listAssignablePermissions(
  signal?: AbortSignal,
): Promise<AssignablePermission[]> {
  return api<AssignablePermission[]>('/permissions', { signal })
}

export function createGroup(
  payload: GroupPayload,
  signal?: AbortSignal,
): Promise<ManagedGroup> {
  return api<ManagedGroup>('/groups', {
    method: 'POST',
    signal,
    body: JSON.stringify(payload),
  })
}

export function updateGroup(
  groupId: number,
  payload: Partial<GroupPayload>,
  signal?: AbortSignal,
): Promise<ManagedGroup> {
  return api<ManagedGroup>(`/groups/${groupId}`, {
    method: 'PATCH',
    signal,
    body: JSON.stringify(payload),
  })
}

export function deleteGroup(
  groupId: number,
  signal?: AbortSignal,
): Promise<void> {
  return api<void>(`/groups/${groupId}`, {
    method: 'DELETE',
    signal,
  })
}

export function listGroupMembers(
  groupId: number,
  signal?: AbortSignal,
): Promise<GroupMember[]> {
  return api<GroupMember[]>(`/groups/${groupId}/members`, { signal })
}

export function addGroupMember(
  groupId: number,
  userId: number,
  signal?: AbortSignal,
): Promise<{ group_id: number; user_id: number; added: boolean }> {
  return api(`/groups/${groupId}/members`, {
    method: 'POST',
    signal,
    body: JSON.stringify({ user_id: userId }),
  })
}

export function removeGroupMember(
  groupId: number,
  userId: number,
  signal?: AbortSignal,
): Promise<void> {
  return api<void>(`/groups/${groupId}/members/${userId}`, {
    method: 'DELETE',
    signal,
  })
}
