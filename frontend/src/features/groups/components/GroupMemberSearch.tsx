import type { GroupAssignableEmployee } from '@/features/groups/api'

type Props = {
  search: string
  setSearch: (value: string) => void
  normalizedSearch: string
  searchPending: boolean
  visibleCandidates: GroupAssignableEmployee[]
  selectedUserId: number | null
  setSelectedUserId: (value: number | null) => void
  busy: boolean
  saving: boolean
  membersReady: boolean
  employeesReady: boolean
  handleAdd: () => Promise<void>
}

export default function GroupMemberSearch({
  search,
  setSearch,
  normalizedSearch,
  searchPending,
  visibleCandidates,
  selectedUserId,
  setSelectedUserId,
  busy,
  saving,
  membersReady,
  employeesReady,
  handleAdd,
}: Props) {
  return (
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
  )
}
