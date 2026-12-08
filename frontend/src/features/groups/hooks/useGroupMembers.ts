import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { groupQueries } from '@/features/groups/queries'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'

import { useGroupMutations } from '@/features/groups/mutations'
import { useGroupMutationGuard } from './useGroupMutationGuard'
import type {
  GroupAssignableEmployee,
  GroupMember,
  ManagedGroup,
} from '@/features/groups/api'
import { getApiMessage } from '@/utils/errors'

type Props = {
  group: ManagedGroup
}

const EMPTY_MEMBERS: GroupMember[] = []
const EMPTY_EMPLOYEES: GroupAssignableEmployee[] = []

export function useGroupMembers({ group }: Props) {
  const mutations = useGroupMutations()
  const guard = useGroupMutationGuard()

  const membersQuery = useQuery(
    groupQueries.members(group.id),
  )

  const employeesQuery = useQuery({
    ...groupQueries.employees(),
    enabled: !group.is_system,
  })

  const members = membersQuery.data ?? EMPTY_MEMBERS
  const employees = group.is_system
    ? EMPTY_EMPLOYEES
    : employeesQuery.data ?? EMPTY_EMPLOYEES

  const membersLoaded = membersQuery.isSuccess
  const loading =
    membersQuery.isPending ||
    (!group.is_system && employeesQuery.isPending)

  const membersReady =
    membersLoaded && !membersQuery.isFetching

  const employeesReady =
    !group.is_system &&
    employeesQuery.isSuccess &&
    !employeesQuery.isFetching

  const queryError = membersQuery.isError
    ? getApiMessage(membersQuery.error)
    : !group.is_system && employeesQuery.isError
      ? 'اعضای گروه دریافت شدند، اما فهرست کارکنان بارگذاری نشد.'
      : ''
  const [search, setSearch] = useState('')
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null)
  const saving =
    mutations.addMember.isPending ||
    mutations.removeMember.isPending

  const busy = guard.busy
  const [error, setError] = useState('')

  async function handleAdd() {
    if (
      group.is_system ||
      !membersReady ||
      !employeesReady ||
      busy ||
      selectedUserId === null ||
      !employees.some(
        (employee) => employee.id === selectedUserId
      ) ||
      members.some((member) => member.id === selectedUserId)
    ) return

    if (!guard.acquire()) return

    setError('')

    try {
      await mutations.addMember.mutateAsync({
        groupId: group.id,
        userId: selectedUserId,
      })

      if (!guard.canUpdateUI()) return
      setSelectedUserId(null)
      setSearch('')
    } catch (cause) {
      if (guard.canUpdateUI()) {
        setError(getApiMessage(cause))
      }
    } finally {
      guard.release()
    }
  }

  async function handleRemove(userId: number) {
    if (
      group.is_system ||
      !membersReady ||
      busy ||
      !members.some((member) => member.id === userId)
    ) return

    if (!guard.acquire()) return

    setError('')

    try {
      await mutations.removeMember.mutateAsync({
        groupId: group.id,
        userId,
      })
    } catch (cause) {
      if (guard.canUpdateUI()) {
        setError(getApiMessage(cause))
      }
    } finally {
      guard.release()
    }
  }

  const normalizedSearch =
    search.trim().toLocaleLowerCase()

  const debouncedSearch = useDebouncedValue(
    normalizedSearch,
    250,
  )

  const searchPending =
    normalizedSearch !== debouncedSearch

  const memberIds = useMemo(
    () => new Set(members.map((member) => member.id)),
    [members],
  )

  const searchableEmployees = useMemo(
    () =>
      employees.map((employee) => ({
        employee,
        searchableText: [
          employee.personnel_number,
          employee.first_name,
          employee.last_name,
        ].join(' ').toLocaleLowerCase(),
      })),
    [employees],
  )

  const candidates = useMemo(() => {
    if (!debouncedSearch) return []

    return searchableEmployees
      .filter(
        ({ employee, searchableText }) =>
          !memberIds.has(employee.id) &&
          searchableText.includes(debouncedSearch),
      )
      .slice(0, 20)
      .map(({ employee }) => employee)
  }, [debouncedSearch, searchableEmployees, memberIds])

  const visibleCandidates =
    searchPending || !normalizedSearch
      ? []
      : candidates

  return {
    members,
    membersLoaded,
    loading,
    membersReady,
    employeesReady,
    queryError,
    search,
    setSearch,
    selectedUserId,
    setSelectedUserId,
    saving,
    busy,
    error,
    normalizedSearch,
    searchPending,
    visibleCandidates,
    handleAdd,
    handleRemove,
  }
}
