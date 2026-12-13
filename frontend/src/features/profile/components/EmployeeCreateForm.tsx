import { UserRoundPlus } from 'lucide-react'
import type { useEmployeeCreation } from '@/features/profile/hooks/useEmployeeCreation'
import type { ProfileOptions } from '@/api/types'

export default function EmployeeCreateForm({ form, options }: {
  form: ReturnType<typeof useEmployeeCreation>
  options: ProfileOptions
}) {
  const {
    employeeFirstName,
    employeeLastName,
    setEmployeeFirstName,
    setEmployeeLastName,
    employeeNumber,
    employeeNationalId,
    employeeBuilding,
    employeeDepartment,
    setEmployeeNumber,
    setEmployeeNationalId,
    setEmployeeBuilding,
    setEmployeeDepartment,
    employeeBusy,
    employeeError,
    employeeSuccess,
    setEmployeeError,
    setEmployeeSuccess,
    createEmployee,
  } = form

  return (
    <form onSubmit={(event) => void createEmployee(event)} className="rounded-lg border border-line bg-surface p-4 sm:p-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:gap-3">
        <div className="flex flex-col gap-2">
          <label htmlFor="new-employee-number" className="text-sm font-semibold text-ink">کد پرسنلی</label>
          <input
            id="new-employee-number"
            type="text"
            required
            maxLength={32}
            autoComplete="off"
            value={employeeNumber}
            disabled={employeeBusy}
            onChange={(event) => {
              setEmployeeNumber(event.target.value)
              setEmployeeError('')
              setEmployeeSuccess('')
            }}
            className="min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent lg:min-h-10"
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="new-employee-national-id" className="text-sm font-semibold text-ink">
            کد ملی
          </label>
          <input
            id="new-employee-national-id"
            type="text"
            inputMode="numeric"
            pattern="[0-9]{10}"
            minLength={10}
            maxLength={10}
            required
            autoComplete="off"
            value={employeeNationalId}
            disabled={employeeBusy}
            onChange={(event) => {
              setEmployeeNationalId(event.target.value)
              setEmployeeError('')
              setEmployeeSuccess('')
            }}
            className="min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent lg:min-h-10"
          />
          <p className="text-xs text-muted">
            رمز اولیه کاربر برابر کد ملی است.
          </p>
        </div>
        {[
          { id: 'first-name', label: 'نام (اختیاری)', value: employeeFirstName, setter: setEmployeeFirstName },
          { id: 'last-name', label: 'نام خانوادگی (اختیاری)', value: employeeLastName, setter: setEmployeeLastName },
        ].map(({ id, label, value, setter }) => (
          <div key={id} className="flex flex-col gap-2">
            <label htmlFor={`new-employee-${id}`} className="text-sm font-semibold text-ink">{label}</label>
            <input
              id={`new-employee-${id}`}
              type="text"
              maxLength={150}
              autoComplete="off"
              value={value}
              disabled={employeeBusy}
              onChange={(event) => {
                setter(event.target.value)
                setEmployeeError('')
                setEmployeeSuccess('')
              }}
              className="min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent lg:min-h-10"
            />
          </div>
        ))}
        <div className="flex flex-col gap-2">
          <label htmlFor="new-employee-building" className="text-sm font-semibold text-ink">شماره ساختمان</label>
          <select
            id="new-employee-building"
            value={employeeBuilding}
            required
            disabled={employeeBusy}
            onChange={(event) => {
              setEmployeeBuilding(event.target.value)
              setEmployeeError('')
              setEmployeeSuccess('')
            }}
            className="min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent lg:min-h-10"
          >
            <option value="" disabled>انتخاب ساختمان</option>
            {options.buildings.map((option) => (
              <option key={option.id} value={String(option.id)}>{option.number}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="new-employee-department" className="text-sm font-semibold text-ink">شماره دپارتمان</label>
          <select
            id="new-employee-department"
            value={employeeDepartment}
            required
            disabled={employeeBusy}
            onChange={(event) => {
              setEmployeeDepartment(event.target.value)
              setEmployeeError('')
              setEmployeeSuccess('')
            }}
            className="min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent lg:min-h-10"
          >
            <option value="" disabled>انتخاب دپارتمان</option>
            {options.departments.map((option) => (
              <option key={option.id} value={String(option.id)}>{option.number}</option>
            ))}
          </select>
        </div>
      </div>
      <p className="mt-4 text-xs leading-7 text-muted">
        حساب کاربر جدید فعال خواهد بود. رمز اولیه برابر کد ملی است و تغییر آن در اولین ورود اجباری است.
      </p>
      {employeeError && <p role="alert" className="mt-3 text-sm text-negative">{employeeError}</p>}
      {employeeSuccess && <p role="status" className="mt-3 text-sm text-positive">{employeeSuccess}</p>}
      <div className="mt-5 flex justify-end lg:mt-3">
        <button
          type="submit"
          disabled={employeeBusy || !employeeNumber.trim() || !/^[0-9]{10}$/.test(employeeNationalId.trim()) || !employeeBuilding || !employeeDepartment}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-accent px-5 text-sm font-semibold text-[var(--accent-contrast)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <UserRoundPlus aria-hidden="true" size={17} />
          {employeeBusy ? 'در حال ایجاد…' : 'ایجاد کاربر'}
        </button>
      </div>
    </form>
  )
}
