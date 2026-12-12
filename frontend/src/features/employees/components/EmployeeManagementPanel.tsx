import { useState } from 'react'
import { Search } from 'lucide-react'
import { getApiMessage } from '@/utils/errors'
import { useEmployeeMutations } from '../hooks/useEmployeeMutations'
import type { EmployeePasswordReset, EmployeeUpdate } from '../api'
import EmployeeEditForm from './EmployeeEditForm'
import EmployeePasswordResetForm from './EmployeePasswordResetForm'
import EmployeeViewerRoleControl from './EmployeeViewerRoleControl'
import { useEmployeeSearch, EMPLOYEE_SEARCH_MAX_LENGTH } from '../hooks/useEmployeeSearch'

export default function EmployeeManagementPanel({ currentUserId }: { currentUserId: number }) {
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const query = useEmployeeSearch(search, true)
  const selected = query.results.find(employee => employee.id === selectedId)
  const mutations = useEmployeeMutations()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function saveEmployee(payload: EmployeeUpdate) {
    if (!selected || !query.ready || !selected.capabilities.can_edit || mutations.busy) return
    if (selected.id === currentUserId && payload.is_active === false) return
    setMessage('')
    setError('')
    try {
      const outcome = await mutations.update(selected.id, payload)
      if (!mutations.canUpdateUI()) return
      if (outcome === 'saved') setMessage('اطلاعات کاربر با موفقیت ذخیره شد.')
      if (outcome === 'busy') setError('عملیات دیگری در حال انجام است.')
    } catch (failure) {
      if (mutations.canUpdateUI()) setError(getApiMessage(failure))
    }
  }

  async function resetPassword(payload: EmployeePasswordReset) {
    if (!selected || !query.ready || !selected.capabilities.can_reset_password || mutations.busy) return
    setMessage('')
    setError('')
    try {
      const outcome = await mutations.resetPassword(selected.id, payload)
      if (!mutations.canUpdateUI()) return
      if (outcome === 'saved') setMessage('رمز عبور بازنشانی شد. کاربر باید در ورود بعدی رمز خود را تغییر دهد.')
      if (outcome === 'busy') setError('عملیات دیگری در حال انجام است.')
    } catch {
      // Do not display raw password-related errors or request details.
      if (mutations.canUpdateUI()) setError('بازنشانی رمز تأیید نشد. وضعیت حساب را بررسی کنید و در صورت نیاز با رمز معتبر دیگری اقدام کنید.')
    }
  }

  async function setViewerRole(enabled: boolean) {
    if (!selected || !query.ready || !selected.capabilities.can_manage_viewer_role || mutations.busy) return
    if (!selected.roles.includes('Employee') || selected.roles.includes('Viewer') === enabled) return
    setMessage('')
    setError('')
    try {
      const outcome = await mutations.setViewerRole(selected.id, enabled)
      if (!mutations.canUpdateUI()) return
      if (outcome === 'saved') setMessage('نقش Viewer با موفقیت به‌روزرسانی شد.')
      if (outcome === 'busy') setError('عملیات دیگری در حال انجام است.')
    } catch (failure) {
      if (mutations.canUpdateUI()) setError(getApiMessage(failure))
    }
  }

  const pending = query.searchPending || query.loading || query.refreshing

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-4 sm:p-5">
      <label htmlFor="employee-management-search" className="text-sm font-semibold text-ink">
        جست‌وجوی کاربران
      </label>
      <div className="flex items-center gap-2 rounded-lg border border-line px-3">
        <Search aria-hidden="true" size={18} className="text-muted" />
        <input
          id="employee-management-search"
          value={search}
          maxLength={EMPLOYEE_SEARCH_MAX_LENGTH}
          autoComplete="off"
          disabled={mutations.busy}
          placeholder="نام، نام خانوادگی یا کد پرسنلی"
          className="min-h-12 w-full min-w-0 bg-surface text-sm text-ink"
          onChange={event => {
            setMessage('')
            setError('')
            setSelectedId(null)
            setSearch(event.target.value)
          }}
        />
      </div>
      {!search.trim() && <p className="text-sm text-muted">برای مشاهده کاربران، عبارت جست‌وجو را وارد کنید.</p>}
      {query.invalidSearch && <p role="alert" className="text-sm text-negative">عبارت جست‌وجو بیش از حد طولانی است.</p>}
      {pending && <p role="status" className="text-sm text-muted">در حال جست‌وجو…</p>}
      {query.error && (
        <div className="flex flex-col gap-2">
          <p role="alert" className="text-sm text-negative">{query.error}</p>
          <button type="button" className="min-h-10 rounded-lg border border-line px-3 text-sm" onClick={() => void query.refresh()}>تلاش مجدد</button>
        </div>
      )}
      {query.ready && query.results.length === 0 && <p role="status" className="text-sm text-muted">کاربری یافت نشد.</p>}
      {query.results.length > 0 && (
        <ul aria-label="نتایج جست‌وجوی کاربران" className="m-0 flex list-none flex-col gap-2 p-0">
          {query.results.map(employee => (
            <li key={employee.id}>
              <button
                type="button"
                aria-pressed={selectedId === employee.id}
                disabled={!query.ready || mutations.busy}
                onClick={() => { setSelectedId(employee.id); setMessage(''); setError('') }}
                className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-right text-sm text-ink aria-pressed:border-accent disabled:opacity-60"
              >
                <span>{[employee.first_name, employee.last_name].filter(Boolean).join(' ') || 'بدون نام'} — {employee.personnel_number}</span>
                <span className={employee.is_active ? 'text-positive' : 'text-negative'}>{employee.is_active ? 'فعال' : 'غیرفعال'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <button type="button" disabled={!query.ready || mutations.busy} onClick={() => void query.loadMore()} className="min-h-10 rounded-lg border border-line px-3 text-sm disabled:opacity-50">
          {query.loadingMore ? 'در حال دریافت…' : 'نمایش کاربران بیشتر'}
        </button>
      )}
      {mutations.busy && <p role="status" className="text-sm text-muted">در حال ذخیره اطلاعات کاربر…</p>}
      {message && <p role="status" className="text-sm text-positive">{message}</p>}
      {error && <p role="alert" className="text-sm text-negative">{error}</p>}
      {selected && query.ready && (
        <section aria-label="اطلاعات کاربر انتخاب‌شده" className="rounded-lg border border-line bg-raised p-3 text-sm text-ink">
          <h3 className="mb-3 font-bold">اطلاعات کاربر انتخاب‌شده</h3>
          <dl className="grid grid-cols-2 gap-2">
            <dt>نام و نام خانوادگی</dt><dd>{[selected.first_name, selected.last_name].filter(Boolean).join(' ') || '—'}</dd>
            <dt>کد پرسنلی</dt><dd>{selected.personnel_number}</dd>
            <dt>ساختمان</dt><dd>{selected.building_number || '—'}</dd>
            <dt>دپارتمان</dt><dd>{selected.department_number || '—'}</dd>
            <dt>وضعیت حساب</dt><dd>{selected.is_active ? 'فعال' : 'غیرفعال'}</dd>
            <dt>الزام تغییر رمز</dt><dd>{selected.must_change_password ? 'بله' : 'خیر'}</dd>
            <dt>نقش‌ها</dt><dd>{selected.roles.join('، ') || '—'}</dd>
          </dl>
          {selected.capabilities.can_edit && <EmployeeEditForm key={selected.id} employee={selected} isSelf={selected.id === currentUserId} busy={mutations.busy} onSave={saveEmployee} />}
          {selected.capabilities.can_reset_password && <EmployeePasswordResetForm key={`reset-${selected.id}`} employee={selected} busy={mutations.busy} onReset={resetPassword} />}
          {selected.capabilities.can_manage_viewer_role && selected.roles.includes('Employee') && <EmployeeViewerRoleControl key={`viewer-${selected.id}-${selected.roles.includes('Viewer')}`} employee={selected} busy={mutations.busy} onSave={setViewerRole} />}
          {!Object.values(selected.capabilities).some(Boolean) && <p className="mt-3 text-muted">فقط امکان مشاهده اطلاعات این کاربر را دارید.</p>}
        </section>
      )}
    </div>
  )
}
