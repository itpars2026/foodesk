import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ProfileOption } from '@/api/types'
import ProfileSelect from '@/features/profile/components/ProfileSelect'
import { profileQueries } from '@/features/profile/queries'
import type { EmployeeSearchResult, EmployeeUpdate } from '../api'

function optionValue(number: string, options: ProfileOption[]) {
  return number ? String(options.find(option => option.number === number)?.id ?? `missing:${number}`) : ''
}

const inputClass = 'min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink lg:min-h-10 disabled:opacity-60'

export default function EmployeeEditForm({ employee, isSelf, busy, onSave }: {
  employee: EmployeeSearchResult
  isSelf: boolean
  busy: boolean
  onSave: (payload: EmployeeUpdate) => Promise<void>
}) {
  const [firstName, setFirstName] = useState(employee.first_name)
  const [lastName, setLastName] = useState(employee.last_name)
  const [building, setBuilding] = useState(employee.building_number ?? '')
  const [department, setDepartment] = useState(employee.department_number ?? '')
  const [active, setActive] = useState(employee.is_active)
  const [confirmed, setConfirmed] = useState(false)
  const options = useQuery(profileQueries.options())
  const buildings = options.data?.buildings ?? []
  const departments = options.data?.departments ?? []
  const payload: EmployeeUpdate = {}
  if (firstName.trim() !== employee.first_name) payload.first_name = firstName.trim()
  if (lastName.trim() !== employee.last_name) payload.last_name = lastName.trim()
  if (building !== (employee.building_number ?? '')) payload.building_number = building
  if (department !== (employee.department_number ?? '')) payload.department_number = department
  const statusChanged = !isSelf && active !== employee.is_active
  if (statusChanged) payload.is_active = active
  const validOptions = (payload.building_number === undefined || buildings.some(option => option.number === building)) &&
    (payload.department_number === undefined || departments.some(option => option.number === department))
  const disabled = busy || !employee.capabilities.can_edit
  const canSave = !disabled && Object.keys(payload).length > 0 && validOptions &&
    (!(payload.building_number !== undefined || payload.department_number !== undefined) || (!options.isFetching && !options.isError)) &&
    (!statusChanged || confirmed)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (canSave) void onSave(payload)
  }

  return (
    <form aria-label="ویرایش کاربر" onSubmit={submit} className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
      <h3 className="font-bold">ویرایش کاربر</h3>
      <label className="flex flex-col gap-2">کد پرسنلی کاربر
        <input className={inputClass} value={employee.personnel_number} readOnly />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-2">نام
          <input className={inputClass} maxLength={150} value={firstName} disabled={disabled} onChange={event => setFirstName(event.target.value)} />
        </label>
        <label className="flex flex-col gap-2">نام خانوادگی
          <input className={inputClass} maxLength={150} value={lastName} disabled={disabled} onChange={event => setLastName(event.target.value)} />
        </label>
        <ProfileSelect id="managed-employee-building" label="شماره ساختمان" value={optionValue(building, buildings)} currentNumber={building || null} options={buildings} disabled={disabled || options.isFetching || options.isError || !options.data} onChange={value => {
          const option = buildings.find(item => String(item.id) === value)
          if (option) setBuilding(option.number)
        }} />
        <ProfileSelect id="managed-employee-department" label="شماره دپارتمان" value={optionValue(department, departments)} currentNumber={department || null} options={departments} disabled={disabled || options.isFetching || options.isError || !options.data} onChange={value => {
          const option = departments.find(item => String(item.id) === value)
          if (option) setDepartment(option.number)
        }} />
      </div>
      {options.isFetching && <p role="status" className="text-muted">در حال دریافت ساختمان‌ها و دپارتمان‌ها…</p>}
      {options.isError && <div><p role="alert" className="text-negative">دریافت ساختمان‌ها و دپارتمان‌ها ناموفق بود.</p><button type="button" disabled={disabled} onClick={() => void options.refetch()}>دریافت مجدد گزینه‌ها</button></div>}
      <label className="flex flex-col gap-2">وضعیت جدید حساب
        <select className={inputClass} value={(isSelf ? employee.is_active : active) ? 'active' : 'inactive'} disabled={disabled || isSelf} onChange={event => { setActive(event.target.value === 'active'); setConfirmed(false) }}>
          <option value="active">فعال</option>
          <option value="inactive">غیرفعال</option>
        </select>
      </label>
      {isSelf && <p className="text-muted">امکان غیرفعال کردن حساب خودتان وجود ندارد.</p>}
      {statusChanged && <div className="rounded-lg border border-line p-3">
        <p>{active ? 'با فعال‌سازی، کاربر دوباره امکان ورود خواهد داشت.' : 'با غیرفعال‌سازی، امکان ورود کاربر قطع می‌شود؛ رزروهای گذشته و آینده حفظ می‌شوند.'}</p>
        <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={confirmed} disabled={disabled} onChange={event => setConfirmed(event.target.checked)} /> تغییر وضعیت حساب را تأیید می‌کنم</label>
      </div>}
      <button type="submit" disabled={!canSave} className="min-h-11 rounded-lg bg-accent px-5 font-semibold text-[var(--accent-contrast)] disabled:opacity-50">{busy ? 'در حال ذخیره…' : 'ذخیره اطلاعات کاربر'}</button>
    </form>
  )
}
