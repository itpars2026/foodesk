import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { api } from '@/api/client'
import type { ProfileOptions } from '@/api/types'
import { queryKeys } from '@/app/queryKeys'
import { getApiMessage } from '@/utils/errors'
import type { useEmployeeCreation } from '@/features/profile/hooks/useEmployeeCreation'
import type { useProfileSubmissionGuard } from '@/features/profile/hooks/useProfileSubmissionGuard'
import EmployeeCreateForm from './EmployeeCreateForm'
import ProfileSection from './ProfileSection'

type Kind = 'buildings' | 'departments'
type Guard = ReturnType<typeof useProfileSubmissionGuard>
type CreatedReference = ProfileOptions['buildings'][number]

function ReferenceForm({ kind, guard, allowed, onCreated }: {
  kind: Kind
  guard: Guard
  allowed: boolean
  onCreated: (id: string) => void
}) {
  const client = useQueryClient()
  const [number, setNumber] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const label = kind === 'buildings' ? 'ساختمان' : 'دپارتمان'
  const maxLength = kind === 'buildings' ? 5 : 3

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = number.trim()
    if (!allowed || busy || !value || value.length > maxLength) return
    const release = guard.beginSubmission()
    if (!release) return
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const created = await guard.scope.run(signal => api<CreatedReference>(`/employees/${kind}`, {
        method: 'POST',
        body: JSON.stringify({ number: value }),
        signal,
      }))
      if (!guard.scope.isActive()) return
      await client.cancelQueries({ queryKey: queryKeys.profile.options, exact: true })
      if (!guard.scope.isActive()) return
      client.setQueryData<ProfileOptions>(queryKeys.profile.options, previous => {
        if (!previous) return previous
        const entries = [...previous[kind].filter(item => item.id !== created.id), created]
        entries.sort((a, b) => a.number < b.number ? -1 : a.number > b.number ? 1 : 0)
        return { ...previous, [kind]: entries }
      })
      // Mark stale without making a successful create depend on another HTTP request.
      void client.invalidateQueries({ queryKey: queryKeys.profile.options, exact: true, refetchType: 'none' })
      if (!guard.canUpdateUI()) return
      onCreated(String(created.id))
      setNumber('')
      setSuccess(`${label} با موفقیت ایجاد شد.`)
    } catch (cause) {
      if (guard.canUpdateUI()) setError(getApiMessage(cause))
    } finally {
      release()
      if (guard.canUpdateUI()) setBusy(false)
    }
  }

  return (
    <form onSubmit={event => void submit(event)} className="flex flex-col gap-3">
      <label htmlFor={`new-reference-${kind}`} className="text-sm font-semibold text-ink">شماره {label} جدید</label>
      <input id={`new-reference-${kind}`} type="text" required maxLength={maxLength} autoComplete="off"
        value={number} disabled={busy} onChange={event => { setNumber(event.target.value); setError(''); setSuccess('') }}
        className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent" />
      {error && <p role="alert" className="text-sm text-negative">{error}</p>}
      {success && <p role="status" className="text-sm text-positive">{success}</p>}
      <div className="flex justify-end">
        <button type="submit" disabled={busy || !number.trim() || !allowed}
          className="min-h-11 rounded-lg bg-accent px-5 text-sm font-semibold text-[var(--accent-contrast)] disabled:opacity-50">
          {busy ? 'در حال ایجاد…' : `ایجاد ${label}`}
        </button>
      </div>
    </form>
  )
}

export default function EmployeeCreationPanel({ form, options, guard, canCreateReferences }: {
  form: ReturnType<typeof useEmployeeCreation>
  options: ProfileOptions
  guard: Guard
  canCreateReferences: boolean
}) {
  const [expanded, setExpanded] = useState<'employee' | Kind | null>('employee')
  function toggle(section: 'employee' | Kind) {
    setExpanded(current => current === section ? null : section)
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2" aria-label="روش افزودن">
        <span className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-[var(--accent-contrast)]">ثبت دستی</span>
      </div>
      <ProfileSection compact id="manual-employee" title="افزودن کاربر" expanded={expanded === 'employee'} onToggle={() => toggle('employee')}>
        <EmployeeCreateForm form={form} options={options} />
      </ProfileSection>
      {canCreateReferences && (
        <>
          <ProfileSection compact id="manual-building" title="افزودن ساختمان" expanded={expanded === 'buildings'} onToggle={() => toggle('buildings')}>
            <ReferenceForm kind="buildings" guard={guard} allowed={canCreateReferences} onCreated={form.setEmployeeBuilding} />
          </ProfileSection>
          <ProfileSection compact id="manual-department" title="افزودن دپارتمان" expanded={expanded === 'departments'} onToggle={() => toggle('departments')}>
            <ReferenceForm kind="departments" guard={guard} allowed={canCreateReferences} onCreated={form.setEmployeeDepartment} />
          </ProfileSection>
        </>
      )}
    </div>
  )
}
