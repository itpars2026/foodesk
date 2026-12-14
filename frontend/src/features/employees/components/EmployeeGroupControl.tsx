import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { queryKeys } from '@/app/queryKeys'
import { getApiMessage } from '@/utils/errors'
import { getEmployeeGroups } from '../api'
import type { EmployeeGroup, EmployeeGroupChanges } from '../api'

type Props = {
  employeeId: number
  busy: boolean
  onSave: (payload: EmployeeGroupChanges) => Promise<void>
}

export default function EmployeeGroupControl({ employeeId, busy, onSave }: Props) {
  const query = useQuery({
    queryKey: [...queryKeys.groups.all, 'employee-memberships', employeeId],
    queryFn: ({ signal }) => getEmployeeGroups(employeeId, signal),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  if (query.isFetching || query.isPending) return <p role="status" className="text-muted">در حال دریافت گروه‌ها…</p>
  if (query.isError) return (
    <div>
      <p role="alert" className="text-negative">{getApiMessage(query.error)}</p>
      <button type="button" disabled={busy} onClick={() => void query.refetch()}>تلاش مجدد</button>
    </div>
  )
  if (query.data.id !== employeeId) return <p role="alert" className="text-negative">اطلاعات گروه‌ها نامعتبر است.</p>
  return <GroupForm key={JSON.stringify(query.data.groups)} groups={query.data.groups} busy={busy} onSave={onSave} />
}

function GroupForm({ groups, busy, onSave }: Omit<Props, 'employeeId'> & { groups: EmployeeGroup[] }) {
  const [selected, setSelected] = useState(() => groups.filter(group => group.selected).map(group => group.id))
  const [confirmed, setConfirmed] = useState(false)
  const add = groups.filter(group => !group.selected && selected.includes(group.id))
  const remove = groups.filter(group => group.selected && group.removable && !selected.includes(group.id))
  const changed = add.length > 0 || remove.length > 0

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !changed || !confirmed) return
    setConfirmed(false)
    void onSave({ add_group_ids: add.map(group => group.id), remove_group_ids: remove.map(group => group.id) })
  }

  return (
    <form aria-label="مدیریت گروه‌های کاربر" onSubmit={submit} className="flex flex-col gap-2">
      <p className="text-muted">گروه‌های موردنظر را انتخاب کنید. گروه پایه Employee پس از عضویت قابل حذف نیست.</p>
      <fieldset disabled={busy} className="flex flex-col gap-2">
        <legend className="sr-only">گروه‌ها</legend>
        {groups.map(group => (
          <label key={group.id} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2">
            <input type="checkbox" checked={selected.includes(group.id)} disabled={busy || (group.selected && !group.removable)} onChange={event => {
              const checked = event.target.checked
              setConfirmed(false)
              setSelected(previous => checked ? [...previous, group.id] : previous.filter(id => id !== group.id))
            }} />
            <span>{group.name}</span>
            {group.selected && !group.removable && <span className="text-muted">(غیرقابل حذف)</span>}
          </label>
        ))}
      </fieldset>
      {changed && <div className="text-sm">
        {add.length > 0 && <p>افزودن: {add.map(group => group.name).join('، ')}</p>}
        {remove.length > 0 && <p>حذف: {remove.map(group => group.name).join('، ')}</p>}
      </div>}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={confirmed} disabled={busy || !changed} onChange={event => setConfirmed(event.target.checked)} />
        تغییر عضویت گروه‌ها را تأیید می‌کنم
      </label>
      <button type="submit" disabled={busy || !changed || !confirmed} className="min-h-11 self-start rounded-lg bg-coral px-4 text-sm font-semibold text-slate-950 disabled:opacity-50">ذخیره گروه‌ها</button>
    </form>
  )
}
