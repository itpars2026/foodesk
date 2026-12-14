import { screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'
import { server } from '@tests/support/server'
import { renderWithQueryClient } from '@tests/support/queryClient'
import EmployeeManagementPanel from '@/features/employees/components/EmployeeManagementPanel'
import ProfilePage from '@/pages/ProfilePage'
import type { User } from '@/api/types'

const employee = {
  id: 2, personnel_number: '1002', first_name: 'علی', last_name: 'احمدی',
  building_number: '21', department_number: '107', is_active: true,
  must_change_password: false, roles: ['Employee'],
  capabilities: { can_edit: false, can_reset_password: false, can_manage_viewer_role: false },
}
const actor: User = {
  id: 1, username: '1001', first_name: '', last_name: '', is_active: true,
  is_superuser: false, must_change_password: false, roles: ['hrFood'],
  permissions: ['core.view_customuser'],
}
function mockProfile() {
  server.use(
    http.get('*/api/v1/auth/profile', () => HttpResponse.json({ personnel_number: '1001', building: 1, building_number: '21', department: 1, department_number: '107' })),
    http.get('*/api/v1/auth/profile-options', () => HttpResponse.json({ buildings: [{ id: 1, number: '21' }], departments: [{ id: 1, number: '107' }] })),
  )
}

describe('employee management panel', () => {
  it('opens only details by default and allows independent accordion toggles', async () => {
    const target = { ...employee, capabilities: { can_edit: true, can_reset_password: true, can_manage_viewer_role: true } }
    server.use(http.get('*/api/v1/employees/search', () => HttpResponse.json({ next: null, previous: null, results: [target] })))
    renderWithQueryClient(<EmployeeManagementPanel currentUserId={actor.id} />)
    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: 'جست‌وجوی کاربران' }), 'علی')
    await user.click(await screen.findByRole('button', { name: /1002/ }))
    const details = screen.getByRole('button', { name: 'اطلاعات کاربر انتخاب‌شده' })
    expect(details).toHaveAttribute('aria-expanded', 'true')
    for (const name of ['ویرایش کاربر', 'بازنشانی رمز عبور', 'مدیریت نقش Viewer']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('form', { name })).not.toBeInTheDocument()
    }
    await user.click(screen.getByRole('button', { name: 'بازنشانی رمز عبور' }))
    expect(details).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'بازنشانی رمز عبور کاربر' })).toHaveClass('bg-coral', 'self-start')
    await user.click(screen.getByRole('button', { name: 'مدیریت نقش Viewer' }))
    expect(screen.getByRole('button', { name: 'افزودن نقش Viewer' })).toHaveClass('bg-coral', 'self-start')
    expect(screen.getByRole('form', { name: 'بازنشانی رمز عبور' })).toBeInTheDocument()
  })

  it('searches and selects an employee without exposing protected actions', async () => {
    const requests: string[] = []
    server.use(http.get('*/api/v1/employees/search', ({ request }) => {
      requests.push(new URL(request.url).searchParams.get('q') ?? '')
      return HttpResponse.json({ next: null, previous: null, results: [employee] })
    }))
    renderWithQueryClient(<EmployeeManagementPanel currentUserId={actor.id} />)
    expect(requests).toEqual([])
    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: 'جست‌وجوی کاربران' }), 'علی')
    await user.click(await screen.findByRole('button', { name: /علی احمدی/ }))
    const details = screen.getByRole('region', { name: 'اطلاعات کاربر انتخاب‌شده' })
    expect(within(details).getByText('فقط امکان مشاهده اطلاعات این کاربر را دارید.')).toBeInTheDocument()
    expect(within(details).queryByRole("form", { name: "ویرایش کاربر" })).not.toBeInTheDocument()
    expect(requests).toEqual(['علی'])
    await user.clear(screen.getByRole('textbox', { name: 'جست‌وجوی کاربران' }))
    expect(screen.queryByRole('region', { name: 'اطلاعات کاربر انتخاب‌شده' })).not.toBeInTheDocument()
  })

  it('loads additional results from the next cursor', async () => {
    server.use(http.get('*/api/v1/employees/search', ({ request }) => {
      const cursor = new URL(request.url).searchParams.get('cursor')
      return HttpResponse.json(cursor ? {
        next: null, previous: null, results: [{ ...employee, id: 3, personnel_number: '1003' }],
      } : { next: '/api/v1/employees/search?cursor=abc', previous: null, results: [employee] })
    }))
    renderWithQueryClient(<EmployeeManagementPanel currentUserId={actor.id} />)
    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: 'جست‌وجوی کاربران' }), 'علی')
    await user.click(await screen.findByRole('button', { name: 'نمایش کاربران بیشتر' }))
    expect(await screen.findByRole('button', { name: /1003/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /1002/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'نمایش کاربران بیشتر' })).not.toBeInTheDocument()
  })

  it('mounts the panel only when the permitted profile section is expanded', async () => {
    mockProfile()
    renderWithQueryClient(<ProfilePage user={actor} />)
    const trigger = await screen.findByRole('button', { name: 'مدیریت کاربران' })
    expect(screen.queryByRole('textbox', { name: 'جست‌وجوی کاربران' })).not.toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(trigger)
    expect(await screen.findByRole('textbox', { name: 'جست‌وجوی کاربران' })).toBeInTheDocument()
    await user.click(trigger)
    expect(screen.queryByRole('textbox', { name: 'جست‌وجوی کاربران' })).not.toBeInTheDocument()
  })

  it('hides employee management from a viewer without employee view permission', async () => {
    mockProfile()
    renderWithQueryClient(<ProfilePage user={{ ...actor, roles: ['Viewer'], permissions: [] }} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'اطلاعات پروفایل' })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'مدیریت کاربران' })).not.toBeInTheDocument()
  })
})

const editableEmployee = { ...employee, capabilities: { ...employee.capabilities, can_edit: true } }

async function openEditableEmployee(initial = editableEmployee, reject = false, currentUserId = actor.id) {
  let current = initial
  const writes: unknown[] = []
  server.use(
    http.get('*/api/v1/employees/search', () => HttpResponse.json({ next: null, previous: null, results: [current] })),
    http.get('*/api/v1/auth/profile-options', () => HttpResponse.json({ buildings: [{ id: 1, number: '21' }, { id: 8, number: '24' }], departments: [{ id: 1, number: '107' }, { id: 9, number: '103' }] })),
    http.patch('*/api/v1/employees/2', async ({ request }) => {
      const payload = await request.json() as Partial<typeof current>
      writes.push(payload)
      if (reject) return HttpResponse.json({ first_name: ['نام نامعتبر است.'] }, { status: 400 })
      current = { ...current, ...payload }
      return HttpResponse.json(current)
    }),
  )
  renderWithQueryClient(<EmployeeManagementPanel currentUserId={currentUserId} />)
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: 'جست‌وجوی کاربران' }), 'علی')
  await user.click(await screen.findByRole('button', { name: /1002/ }))
  await user.click(screen.getByRole('button', { name: 'ویرایش کاربر' }))
  return { user, writes }
}

describe('employee edit form', () => {
  it('prevents self-deactivation while allowing other profile edits', async () => {
    const { user, writes } = await openEditableEmployee(editableEmployee, false, employee.id)
    expect(screen.getByRole('combobox', { name: 'وضعیت جدید حساب' })).toBeDisabled()
    expect(screen.getByText('امکان غیرفعال کردن حساب خودتان وجود ندارد.')).toBeInTheDocument()
    await user.clear(screen.getByRole('textbox', { name: 'نام' }))
    await user.type(screen.getByRole('textbox', { name: 'نام' }), 'رضا')
    await user.click(screen.getByRole('button', { name: 'ذخیره اطلاعات کاربر' }))
    expect(await screen.findByText('اطلاعات کاربر با موفقیت ذخیره شد.')).toBeInTheDocument()
    expect(writes).toEqual([{ first_name: 'رضا' }])
  })

  it('sends only changed fields using building and department numbers', async () => {
    const { user, writes } = await openEditableEmployee()
    expect(screen.getByRole('textbox', { name: 'کد پرسنلی کاربر' })).toHaveAttribute('readonly')
    const save = screen.getByRole('button', { name: 'ذخیره اطلاعات کاربر' })
    expect(save).toBeDisabled()
    await user.clear(screen.getByRole('textbox', { name: 'نام' }))
    await user.type(screen.getByRole('textbox', { name: 'نام' }), 'رضا')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'شماره ساختمان' })).toBeEnabled())
    await user.selectOptions(screen.getByRole('combobox', { name: 'شماره ساختمان' }), '8')
    await user.selectOptions(screen.getByRole('combobox', { name: 'شماره دپارتمان' }), '9')
    await user.click(save)
    expect(await screen.findByText('اطلاعات کاربر با موفقیت ذخیره شد.')).toBeInTheDocument()
    expect(writes).toEqual([{ first_name: 'رضا', building_number: '24', department_number: '103' }])
    expect(await screen.findByRole('button', { name: /رضا احمدی/ })).toBeInTheDocument()
  })

  it('requires explicit confirmation before deactivating an account', async () => {
    const { user, writes } = await openEditableEmployee()
    await user.selectOptions(screen.getByRole('combobox', { name: 'وضعیت جدید حساب' }), 'inactive')
    expect(screen.getByText(/رزروهای گذشته و آینده حفظ می‌شوند/)).toBeInTheDocument()
    const save = screen.getByRole('button', { name: 'ذخیره اطلاعات کاربر' })
    expect(save).toBeDisabled()
    expect(writes).toEqual([])
    await user.click(screen.getByRole('checkbox', { name: 'تغییر وضعیت حساب را تأیید می‌کنم' }))
    await user.click(save)
    expect(await screen.findByText('اطلاعات کاربر با موفقیت ذخیره شد.')).toBeInTheDocument()
    expect(writes).toEqual([{ is_active: false }])
  })

  it('activates an inactive account after confirmation', async () => {
    const { user, writes } = await openEditableEmployee({ ...editableEmployee, is_active: false })
    await user.selectOptions(screen.getByRole('combobox', { name: 'وضعیت جدید حساب' }), 'active')
    await user.click(screen.getByRole('checkbox', { name: 'تغییر وضعیت حساب را تأیید می‌کنم' }))
    await user.click(screen.getByRole('button', { name: 'ذخیره اطلاعات کاربر' }))
    expect(await screen.findByText('اطلاعات کاربر با موفقیت ذخیره شد.')).toBeInTheDocument()
    expect(writes).toEqual([{ is_active: true }])
  })

  it('shows backend errors without resubmitting or claiming success', async () => {
    const { user, writes } = await openEditableEmployee(editableEmployee, true)
    await user.clear(screen.getByRole('textbox', { name: 'نام' }))
    await user.type(screen.getByRole('textbox', { name: 'نام' }), 'رضا')
    await user.click(screen.getByRole('button', { name: 'ذخیره اطلاعات کاربر' }))
    expect(await screen.findByText('نام نامعتبر است.')).toBeInTheDocument()
    expect(writes).toEqual([{ first_name: 'رضا' }])
    expect(screen.queryByText('اطلاعات کاربر با موفقیت ذخیره شد.')).not.toBeInTheDocument()
  })
})

async function openPasswordResetEmployee(reject: boolean | string[] = false, allowed = true) {
  let current = { ...employee, capabilities: { ...employee.capabilities, can_reset_password: allowed } }
  const writes: unknown[] = []
  server.use(
    http.get('*/api/v1/employees/search', () => HttpResponse.json({ next: null, previous: null, results: [current, { ...current, id: 3, personnel_number: '1003' }] })),
    http.post('*/api/v1/employees/2/reset-password', async ({ request }) => {
      const payload = await request.json()
      writes.push(payload)
      if (reject) return HttpResponse.json({ new_password: Array.isArray(reject) ? reject : ['Rejected secret: Example-Password!42'] }, { status: 400 })
      current = { ...current, must_change_password: true }
      return new HttpResponse(null, { status: 204 })
    }),
  )
  renderWithQueryClient(<EmployeeManagementPanel currentUserId={actor.id} />)
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: 'جست‌وجوی کاربران' }), 'علی')
  await user.click(await screen.findByRole('button', { name: /1002/ }))
  if (allowed) await user.click(screen.getByRole('button', { name: 'بازنشانی رمز عبور' }))
  return { user, writes }
}

const temporaryPassword = 'Example-Password!42'

function resetForm() {
  return screen.getByRole('form', { name: 'بازنشانی رمز عبور' })
}

async function enterResetPassword(user: ReturnType<typeof userEvent.setup>, confirmation = temporaryPassword) {
  await user.type(within(resetForm()).getByLabelText('رمز عبور موقت جدید'), temporaryPassword)
  await user.type(within(resetForm()).getByLabelText('تکرار رمز عبور موقت'), confirmation)
}

describe('employee password reset form', () => {
  it('requires matching passwords and explicit confirmation before resetting', async () => {
    const { user, writes } = await openPasswordResetEmployee()
    await enterResetPassword(user, 'different')
    const submit = within(resetForm()).getByRole('button', { name: 'بازنشانی رمز عبور کاربر' })
    expect(submit).toBeDisabled()
    expect(within(resetForm()).getByRole('alert')).toBeInTheDocument()
    const repeat = within(resetForm()).getByLabelText('تکرار رمز عبور موقت')
    await user.clear(repeat)
    await user.type(repeat, temporaryPassword)
    expect(submit).toBeDisabled()
    await user.click(within(resetForm()).getByRole('checkbox'))
    await user.click(submit)
    expect(await screen.findByText(/رمز عبور بازنشانی شد/)).toBeInTheDocument()
    expect(writes).toEqual([{ new_password: temporaryPassword, confirm_password: temporaryPassword }])
    expect(within(resetForm()).getByLabelText('رمز عبور موقت جدید')).toHaveValue('')
    expect(within(resetForm()).getByLabelText('تکرار رمز عبور موقت')).toHaveValue('')
    expect(screen.getByText('بله')).toBeInTheDocument()
  })

  it.each(['1234', '۱۲۳۴', '١٢٣٤'])('blocks numeric-only passwords locally (%s)', async password => {
    const { user, writes } = await openPasswordResetEmployee()
    await user.type(within(resetForm()).getByLabelText('رمز عبور موقت جدید'), password)
    await user.type(within(resetForm()).getByLabelText('تکرار رمز عبور موقت'), password)
    await user.click(within(resetForm()).getByRole('checkbox'))
    const submit = within(resetForm()).getByRole('button', { name: 'بازنشانی رمز عبور کاربر' })
    expect(submit).toBeDisabled()
    expect(within(resetForm()).getByRole('alert')).toHaveTextContent('رمز عبور نباید فقط شامل عدد باشد.')
    await user.click(submit)
    expect(writes).toEqual([])
  })

  it('shows known validation messages without displaying unknown server text', async () => {
    const { user, writes } = await openPasswordResetEmployee([
      'این رمز عبور بسیار رایج است.',
      'This password is too short. It must contain at least 8 characters.',
      'Rejected secret: Example-Password!42',
    ])
    await enterResetPassword(user)
    await user.click(within(resetForm()).getByRole('checkbox'))
    await user.click(within(resetForm()).getByRole('button', { name: 'بازنشانی رمز عبور کاربر' }))
    expect(await within(resetForm()).findByText(/رمز عبور انتخاب‌شده بیش از حد رایج است/)).toBeInTheDocument()
    expect(screen.getByText(/رمز عبور باید حداقل ۸ کاراکتر باشد/)).toBeInTheDocument()
    expect(screen.queryByText(/Rejected secret/)).not.toBeInTheDocument()
    expect(writes).toHaveLength(1)
  })

  it('clears password fields on failure without exposing raw errors or retrying', async () => {
    const { user, writes } = await openPasswordResetEmployee(true)
    await enterResetPassword(user)
    await user.click(within(resetForm()).getByRole('checkbox'))
    await user.click(within(resetForm()).getByRole('button', { name: 'بازنشانی رمز عبور کاربر' }))
    expect(await screen.findByText(/بازنشانی رمز تأیید نشد/)).toBeInTheDocument()
    expect(screen.queryByText(/Rejected secret/)).not.toBeInTheDocument()
    expect(screen.queryByText(/رمز عبور بازنشانی شد/)).not.toBeInTheDocument()
    expect(within(resetForm()).getByLabelText('رمز عبور موقت جدید')).toHaveValue('')
    expect(within(resetForm()).getByLabelText('تکرار رمز عبور موقت')).toHaveValue('')
    expect(writes).toHaveLength(1)
  })

  it('clears unsent passwords when selecting another employee', async () => {
    const { user, writes } = await openPasswordResetEmployee()
    await enterResetPassword(user)
    await user.click(within(resetForm()).getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: /1003/ }))
    expect(screen.queryByRole('form', { name: 'بازنشانی رمز عبور' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'بازنشانی رمز عبور' }))
    expect(within(resetForm()).getByLabelText('رمز عبور موقت جدید')).toHaveValue('')
    expect(within(resetForm()).getByLabelText('تکرار رمز عبور موقت')).toHaveValue('')
    expect(within(resetForm()).getByRole('checkbox')).not.toBeChecked()
    expect(writes).toEqual([])
  })

  it('clears unsent passwords and confirmation when collapsing the accordion', async () => {
    const { user, writes } = await openPasswordResetEmployee()
    await enterResetPassword(user)
    await user.click(within(resetForm()).getByRole('checkbox'))
    const trigger = screen.getByRole('button', { name: 'بازنشانی رمز عبور' })
    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('form', { name: 'بازنشانی رمز عبور' })).not.toBeInTheDocument()
    await user.click(trigger)
    expect(within(resetForm()).getByLabelText('رمز عبور موقت جدید')).toHaveValue('')
    expect(within(resetForm()).getByLabelText('تکرار رمز عبور موقت')).toHaveValue('')
    expect(within(resetForm()).getByRole('checkbox')).not.toBeChecked()
    expect(writes).toEqual([])
  })

  it('hides password reset when the target capability is denied', async () => {
    const { writes } = await openPasswordResetEmployee(false, false)
    expect(screen.queryByRole('button', { name: 'بازنشانی رمز عبور' })).not.toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'بازنشانی رمز عبور' })).not.toBeInTheDocument()
    expect(writes).toEqual([])
  })
})

async function openViewerEmployee(roles = ['Employee'], allowed = true, reject = false) {
  let current = { ...employee, roles, capabilities: { ...employee.capabilities, can_manage_viewer_role: allowed } }
  const writes: unknown[] = []
  server.use(
    http.get('*/api/v1/employees/search', () => HttpResponse.json({ next: null, previous: null, results: [current] })),
    http.patch('*/api/v1/employees/2/viewer-role', async ({ request }) => {
      const payload = await request.json() as { enabled: boolean }
      writes.push(payload)
      if (reject) return HttpResponse.json({ detail: 'تغییر نقش مجاز نیست.' }, { status: 400 })
      current = { ...current, roles: payload.enabled ? ['Employee', 'Viewer'] : ['Employee'] }
      return HttpResponse.json({ id: current.id, roles: current.roles })
    }),
  )
  renderWithQueryClient(<EmployeeManagementPanel currentUserId={actor.id} />)
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: 'جست‌وجوی کاربران' }), 'علی')
  await user.click(await screen.findByRole('button', { name: /1002/ }))
  if (allowed && roles.includes('Employee')) await user.click(screen.getByRole('button', { name: 'مدیریت نقش Viewer' }))
  return { user, writes }
}

function viewerForm() {
  return screen.getByRole('form', { name: 'مدیریت نقش Viewer' })
}

describe('employee Viewer role control', () => {
  it('grants Viewer only after confirmation and preserves Employee', async () => {
    const { user, writes } = await openViewerEmployee()
    const submit = within(viewerForm()).getByRole('button', { name: 'افزودن نقش Viewer' })
    expect(submit).toBeDisabled()
    expect(writes).toEqual([])
    await user.click(within(viewerForm()).getByRole('checkbox'))
    await user.click(submit)
    expect(await screen.findByText('نقش Viewer با موفقیت به‌روزرسانی شد.')).toBeInTheDocument()
    expect(writes).toEqual([{ enabled: true }])
    expect(screen.getByText('Employee، Viewer')).toBeInTheDocument()
    expect(within(viewerForm()).getByRole('button', { name: 'حذف نقش Viewer' })).toBeDisabled()
  })

  it('removes Viewer explicitly without removing Employee', async () => {
    const { user, writes } = await openViewerEmployee(['Employee', 'Viewer'])
    await user.click(within(viewerForm()).getByRole('checkbox'))
    await user.click(within(viewerForm()).getByRole('button', { name: 'حذف نقش Viewer' }))
    expect(await screen.findByText('نقش Viewer با موفقیت به‌روزرسانی شد.')).toBeInTheDocument()
    expect(writes).toEqual([{ enabled: false }])
    expect(screen.getByText('Employee')).toBeInTheDocument()
    expect(within(viewerForm()).getByRole('button', { name: 'افزودن نقش Viewer' })).toBeDisabled()
  })

  it('hides Viewer control when capability is denied', async () => {
    const { writes } = await openViewerEmployee(['Employee'], false)
    expect(screen.queryByRole('form', { name: 'مدیریت نقش Viewer' })).not.toBeInTheDocument()
    expect(writes).toEqual([])
  })

  it('hides Viewer control for Viewer-only accounts', async () => {
    const { writes } = await openViewerEmployee(['Viewer'])
    expect(screen.queryByRole('form', { name: 'مدیریت نقش Viewer' })).not.toBeInTheDocument()
    expect(writes).toEqual([])
  })

  it('reports role rejection without retry or claiming success', async () => {
    const { user, writes } = await openViewerEmployee(['Employee'], true, true)
    await user.click(within(viewerForm()).getByRole('checkbox'))
    await user.click(within(viewerForm()).getByRole('button', { name: 'افزودن نقش Viewer' }))
    expect(await screen.findByText('تغییر نقش مجاز نیست.')).toBeInTheDocument()
    expect(writes).toEqual([{ enabled: true }])
    expect(screen.queryByText('نقش Viewer با موفقیت به‌روزرسانی شد.')).not.toBeInTheDocument()
    expect(within(viewerForm()).getByRole('button', { name: 'افزودن نقش Viewer' })).toBeDisabled()
  })
})

describe('superadmin group management', () => {
  it('loads all groups on expansion and submits only confirmed membership changes', async () => {
    const groups = [
      { id: 1, name: 'Employee', selected: true, removable: false },
      { id: 2, name: 'Viewer', selected: true, removable: true },
      { id: 3, name: 'hrFood', selected: false, removable: true },
      { id: 4, name: 'Finance', selected: false, removable: true },
    ]
    let reads = 0
    const writes: unknown[] = []
    server.use(
      http.get('*/api/v1/employees/search', () => HttpResponse.json({ next: null, previous: null, results: [{
        ...employee, roles: groups.filter(group => group.selected).map(group => group.name),
        capabilities: { ...employee.capabilities, can_manage_groups: true, can_manage_viewer_role: true },
      }] })),
      http.get('*/api/v1/employees/2/groups', () => {
        reads += 1
        return HttpResponse.json({ id: 2, groups })
      }),
      http.patch('*/api/v1/employees/2/groups', async ({ request }) => {
        const payload = await request.json() as { add_group_ids: number[]; remove_group_ids: number[] }
        writes.push(payload)
        for (const group of groups) {
          if (payload.add_group_ids.includes(group.id)) group.selected = true
          if (payload.remove_group_ids.includes(group.id)) group.selected = false
        }
        return HttpResponse.json({ id: 2, groups })
      }),
    )
    renderWithQueryClient(<EmployeeManagementPanel currentUserId={actor.id} />)
    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: 'جست‌وجوی کاربران' }), 'علی')
    await user.click(await screen.findByRole('button', { name: /1002/ }))
    expect(reads).toBe(0)
    expect(screen.queryByRole('button', { name: 'مدیریت نقش Viewer' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'مدیریت گروه‌های کاربر' }))
    const form = await screen.findByRole('form', { name: 'مدیریت گروه‌های کاربر' })
    expect(within(form).getByRole('checkbox', { name: /Employee/ })).toBeDisabled()
    await user.click(within(form).getByRole('checkbox', { name: 'hrFood' }))
    await user.click(within(form).getByRole('checkbox', { name: 'Finance' }))
    await user.click(within(form).getByRole('checkbox', { name: 'Viewer' }))
    const submit = within(form).getByRole('button', { name: 'ذخیره گروه‌ها' })
    expect(submit).toBeDisabled()
    expect(writes).toEqual([])
    await user.click(within(form).getByRole('checkbox', { name: 'تغییر عضویت گروه‌ها را تأیید می‌کنم' }))
    await user.click(submit)
    expect(await screen.findByText('گروه‌های کاربر با موفقیت به‌روزرسانی شدند.')).toBeInTheDocument()
    expect(writes).toEqual([{ add_group_ids: [3, 4], remove_group_ids: [2] }])
    const refreshed = await screen.findByRole('form', { name: 'مدیریت گروه‌های کاربر' })
    expect(within(refreshed).getByRole('checkbox', { name: 'hrFood' })).toBeChecked()
    expect(within(refreshed).getByRole('checkbox', { name: 'Viewer' })).not.toBeChecked()
    expect(within(refreshed).getByRole('button', { name: 'ذخیره گروه‌ها' })).toBeDisabled()
  })
})
