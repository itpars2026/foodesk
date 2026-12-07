import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { groupQueries } from './queries'
import { useDebouncedValue } from './useDebouncedValue'

import { useGroupMutations } from './mutations'
import { useGroupMutationGuard } from './useGroupMutationGuard'
import type {
  GroupAssignableEmployee,
  GroupMember,
  ManagedGroup,
} from './api'
import { getApiMessage } from '../../utils/errors'

type Props = {
  group: ManagedGroup
}

const EMPTY_MEMBERS: GroupMember[] = []
const EMPTY_EMPLOYEES: GroupAssignableEmployee[] = []

export default function GroupMembersPanel({ group }: Props) {
  return (
    <GroupMembersContent
      key={`${group.id}:${group.is_system}`}
      group={group}
    />
  )
}

function GroupMembersContent({ group }: Props) {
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

  return (
    <section className="grid gap-4 rounded-xl border border-line bg-surface p-4">
      <h3 className="m-0 text-base font-bold text-ink">
        اعضای گروه {group.name}
      </h3>

      {(error || queryError) && (
        <p role="alert" className="text-sm text-negative">
          {error || queryError}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-muted">در حال دریافت اعضا…</p>
      ) : (
        <>
          <div className="grid gap-2">
            {members.length === 0 ? (
              <p className="text-sm text-muted">
                این گروه عضوی ندارد.
              </p>
            ) : (
              members.map((member) => (
                <div
                  key={member.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3"
                >
                  <div className="grid gap-1">
                    <span className="text-sm font-semibold text-ink">
                      {[member.first_name, member.last_name]
                        .filter(Boolean)
                        .join(' ') || member.username}
                    </span>
                    <span className="text-xs text-muted" dir="ltr">
                      {member.username}
                    </span>
                  </div>

                  {!group.is_system && (
                    <button
                      type="button"
                      disabled={busy || !membersReady}
                      className="min-h-10 rounded-lg border border-negative px-3 text-sm text-negative disabled:opacity-50"
                      onClick={() => void handleRemove(member.id)}
                    >
                      حذف عضویت
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          {!membersLoaded ? (
            <p className="text-sm text-muted">
              دریافت اعضای گروه ناموفق بود. تغییر عضویت امکان‌پذیر نیست.
            </p>
          ) : group.is_system ? (
            <p className="text-xs text-muted">
              عضویت در گروه‌های سیستمی از این بخش قابل تغییر نیست.
            </p>
          ) : (
            <div className="grid gap-3 border-t border-line pt-4">
              <label className="grid gap-2 text-sm text-ink">
                جست‌وجوی کاربر با کد پرسنلی یا نام
                <input
                  type="search"
                  disabled={busy}
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value)
                    setSelectedUserId(null)
                  }}
                  className="min-h-11 rounded-lg border border-line bg-surface px-3 text-ink"
                />
              </label>

              {searchPending && normalizedSearch && (
                <p
                  role="status"
                  className="text-xs text-muted"
                >
                  در حال جست‌وجو…
                </p>
              )}

              {visibleCandidates.length > 0 && (
                <div className="grid max-h-60 gap-2 overflow-y-auto">
                  {visibleCandidates.map((employee) => (
                    <button
                      key={employee.id}
                      type="button"
                      disabled={
                        busy || !membersReady || !employeesReady
                      }
                      onClick={() => setSelectedUserId(employee.id)}
                      aria-pressed={selectedUserId === employee.id}
                      className="rounded-lg border border-line p-3 text-start text-sm text-ink aria-pressed:border-accent"
                    >
                      {employee.personnel_number} —{' '}
                      {[employee.first_name, employee.last_name]
                        .filter(Boolean)
                        .join(' ')}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                disabled={
                  busy ||
                  !membersReady ||
                  !employeesReady ||
                  selectedUserId === null
                }
                onClick={() => void handleAdd()}
                className="min-h-11 rounded-lg bg-accent px-4 text-sm font-bold text-white disabled:opacity-50"
              >
                {saving ? 'در حال ذخیره…' : 'افزودن به گروه'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
