import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'

import { mockSubsidyFeature, renderWithBranding } from '@tests/support/featureFlags'
import { server } from '@tests/support/server'
import ProfilePage from '@/pages/ProfilePage'
import { queryKeys } from '@/app/queryKeys'
import type { User } from '@/api/types'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  createSessionMutationScope,
  SessionMutationContext,
} from '@/app/sessionMutationScope'
import {
  createTestQueryClient,
  renderWithQueryClient,
} from '@tests/support/queryClient'

const profile = {
  personnel_number: '1001',
  building: 1,
  building_number: '01',
  department: 2,
  department_number: '02',
}

const options = {
  buildings: [{ id: 1, number: '01' }, { id: 3, number: '03' }],
  departments: [{ id: 2, number: '02' }, { id: 4, number: '04' }],
}

let sessionUser: User

function mockProfile(
  roles: string[] = [],
  is_superuser = false,
  permissions: string[] = roles.includes('hrFood')
    ? ['core.add_customuser']
    : [],
) {
  sessionUser = {
    id: 1,
    username: '1001',
    first_name: 'کاربر',
    last_name: 'آزمایشی',
    is_active: true,
    is_superuser,
    must_change_password: false,
    roles,
    permissions,
  }

  server.use(
    http.get('*/api/v1/auth/profile', () => HttpResponse.json(profile)),
    http.get('*/api/v1/auth/profile-options', () => HttpResponse.json(options)),
  )
}

async function openCreationForm() {
  const user = userEvent.setup()
  const trigger = await screen.findByRole('button', { name: 'افزودن' })
  await user.click(trigger)
  const form = screen.getByRole('region', { name: 'افزودن کاربر' })
  return { user, form, trigger }
}

async function fillCreationForm() {
  const { user, form } = await openCreationForm()
  await user.type(within(form).getByRole('textbox', { name: 'کد پرسنلی' }), '10245')
  await user.type(within(form).getByRole('textbox', { name: 'کد ملی' }), '0012345678')
  await user.selectOptions(within(form).getByRole('combobox', { name: 'شماره ساختمان' }), '3')
  await user.selectOptions(within(form).getByRole('combobox', { name: 'شماره دپارتمان' }), '4')
  return { user, form }
}

describe('Profile employee creation', () => {
  it('shows the create-employee accordion to hrFood', async () => {
    mockProfile(['hrFood'])
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    const trigger = await screen.findByRole('button', { name: 'افزودن' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    const user = userEvent.setup()
    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'ایجاد کاربر' })).toBeDisabled()
  })

  it('shows employee creation to a custom group with add permission', async () => {
    mockProfile(['EmployeeOperator'], false, ['core.add_customuser'])
    renderWithQueryClient(<ProfilePage user={sessionUser} />)

    expect(
      await screen.findByRole('button', { name: 'افزودن' }),
    ).toBeInTheDocument()
  })

  it('hides employee creation when the authenticated user lacks add permission', async () => {
    mockProfile(['EmployeeOperator'], false, ['core.view_customuser'])

    renderWithQueryClient(<ProfilePage user={sessionUser} />)

    expect(
      await screen.findByRole('button', { name: 'اطلاعات پروفایل' }),
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('button', { name: 'افزودن' }),
    ).not.toBeInTheDocument()
  })

  it('shows the create-employee accordion to superusers', async () => {
    mockProfile([], true)
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    expect(await screen.findByRole('button', { name: 'افزودن' })).toBeInTheDocument()
  })

  it('does not show employee creation to ordinary employees', async () => {
    mockProfile(['Employee'])
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    expect(await screen.findByRole('heading', { name: 'پروفایل' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'اطلاعات پروفایل' })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'افزودن' })).not.toBeInTheDocument()
  })

  it('submits the exact employee payload and resets the form after success', async () => {
    mockProfile(['hrFood'])
    const bodies: unknown[] = []
    server.use(http.post('*/api/v1/employees', async ({ request }) => {
      bodies.push(await request.json())
      return HttpResponse.json({ id: 42, personnel_number: '10245' }, { status: 201 })
    }))
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    const { user, form } = await fillCreationForm()
    await user.click(within(form).getByRole('button', { name: 'ایجاد کاربر' }))
    expect(await within(form).findByRole('status')).toHaveTextContent('با موفقیت ایجاد شد')
    expect(bodies).toEqual([{
      personnel_number: '10245', national_id: '0012345678', building_number: '03', department_number: '04', is_active: true, first_name: '', last_name: '',
    }])
    expect(within(form).getByRole('textbox', { name: 'کد پرسنلی' })).toHaveValue('')
    expect(within(form).getByRole('textbox', { name: 'کد ملی' })).toHaveValue('')
    expect(within(form).getByRole('combobox', { name: 'شماره ساختمان' })).toHaveValue('')
    expect(within(form).getByRole('combobox', { name: 'شماره دپارتمان' })).toHaveValue('')
  })

  it('creates both organization references, selects them and preserves employee names', async () => {
    mockProfile(['hrFood'])
    const bodies: unknown[] = []
    server.use(
      http.post('*/api/v1/employees/buildings', async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json({ id: 8, number: '00008' }, { status: 201 })
      }),
      http.post('*/api/v1/employees/departments', async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json({ id: 9, number: '009' }, { status: 201 })
      }),
      http.post('*/api/v1/employees', async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json({ id: 42 }, { status: 201 })
      }),
    )
    const { queryClient } = renderWithQueryClient(<ProfilePage user={sessionUser} />)
    const { user, form } = await fillCreationForm()
    await user.type(within(form).getByLabelText('نام (اختیاری)'), 'Ali')
    await user.type(within(form).getByLabelText('نام خانوادگی (اختیاری)'), 'Ahmadi')
    await user.click(screen.getByRole('button', { name: 'افزودن ساختمان' }))
    await user.type(screen.getByLabelText('شماره ساختمان جدید'), '00008')
    await user.click(screen.getByRole('button', { name: 'ایجاد ساختمان' }))
    expect(await screen.findByRole('status')).toHaveTextContent('ساختمان با موفقیت ایجاد شد')
    await user.click(screen.getByRole('button', { name: 'افزودن دپارتمان' }))
    await user.type(screen.getByLabelText('شماره دپارتمان جدید'), '009')
    await user.click(screen.getByRole('button', { name: 'ایجاد دپارتمان' }))
    expect(await screen.findByRole('status')).toHaveTextContent('دپارتمان با موفقیت ایجاد شد')
    await user.click(screen.getByRole('button', { name: 'افزودن کاربر' }))
    const employee = screen.getByRole('region', { name: 'افزودن کاربر' })
    expect(within(employee).getByLabelText('شماره ساختمان')).toHaveValue('8')
    expect(within(employee).getByLabelText('شماره دپارتمان')).toHaveValue('9')
    expect(within(employee).getByLabelText('کد پرسنلی')).toHaveValue('10245')
    expect(within(employee).getByLabelText('نام (اختیاری)')).toHaveValue('Ali')
    expect(queryClient.getQueryData(queryKeys.profile.options)).toEqual({
      buildings: [{ id: 8, number: '00008' }, ...options.buildings],
      departments: [{ id: 9, number: '009' }, ...options.departments],
    })
    await user.click(within(employee).getByRole('button', { name: 'ایجاد کاربر' }))
    expect(await within(employee).findByRole('status')).toHaveTextContent('با موفقیت ایجاد شد')
    expect(bodies).toEqual([
      { number: '00008' }, { number: '009' },
      { personnel_number: '10245', national_id: '0012345678', building_number: '00008', department_number: '009', is_active: true, first_name: 'Ali', last_name: 'Ahmadi' },
    ])
    expect(within(employee).getByLabelText('نام (اختیاری)')).toHaveValue('')
    expect(within(employee).getByLabelText('نام خانوادگی (اختیاری)')).toHaveValue('')
  })

  it('does not expose reference creation to a custom employee creator', async () => {
    mockProfile(['EmployeeOperator'], false, ['core.add_customuser'])
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    await openCreationForm()
    expect(screen.queryByRole('button', { name: 'افزودن ساختمان' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'افزودن دپارتمان' })).not.toBeInTheDocument()
  })

  it('preserves the reference number after an API error', async () => {
    mockProfile(['hrFood'])
    server.use(http.post('*/api/v1/employees/buildings', () => HttpResponse.json({ number: ['Duplicate'] }, { status: 400 })))
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    const { user } = await openCreationForm()
    await user.click(screen.getByRole('button', { name: 'افزودن ساختمان' }))
    await user.type(screen.getByLabelText('شماره ساختمان جدید'), '00008')
    await user.click(screen.getByRole('button', { name: 'ایجاد ساختمان' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByLabelText('شماره ساختمان جدید')).toHaveValue('00008')
  })

  it('displays a duplicate personnel-number API error without clearing fields', async () => {
    mockProfile(['hrFood'])
    server.use(http.post('*/api/v1/employees', () =>
      HttpResponse.json({ personnel_number: ['این کد پرسنلی قبلاً ثبت شده است.'] }, { status: 400 }),
    ))
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    const { user, form } = await fillCreationForm()
    await user.click(within(form).getByRole('button', { name: 'ایجاد کاربر' }))
    expect(await within(form).findByRole('alert')).toBeInTheDocument()
    expect(within(form).getByRole('textbox', { name: 'کد پرسنلی' })).toHaveValue('10245')
  })

  it('uses the authenticated user without repeating the session request', async () => {
    mockProfile(['hrFood'])

    let sessionRequests = 0

    server.use(http.get('*/api/v1/auth/session', () => {
      sessionRequests += 1
      return HttpResponse.json({ detail: 'unavailable' }, { status: 503 })
    }))

    renderWithQueryClient(<ProfilePage user={sessionUser} />)

    const details = await screen.findByRole('button', {
      name: 'اطلاعات پروفایل',
    })

    await userEvent.setup().click(details)

    expect(screen.getByDisplayValue('1001')).toBeInTheDocument()

    expect(
      screen.getByRole('button', { name: 'افزودن' }),
    ).toBeInTheDocument()

    expect(sessionRequests).toBe(0)
  })
})

describe('Profile subsidy access', () => {
  it('hides subsidy settings when the feature is disabled', async () => {
    mockProfile(['Employee'])
    mockSubsidyFeature(false)

    renderWithBranding(
      <SessionMutationContext.Provider value={createSessionMutationScope()}>
        <QueryClientProvider client={createTestQueryClient()}>
          <ProfilePage user={sessionUser} />
        </QueryClientProvider>
      </SessionMutationContext.Provider>,
    )

    expect(
      await screen.findByRole('button', { name: 'اطلاعات پروفایل' }),
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('button', { name: 'تنظیمات یارانه غذا' }),
    ).not.toBeInTheDocument()
  })

  it.each([
    { role: 'Employee', roles: ['Employee'], isSuperuser: false },
    { role: 'Viewer', roles: ['Viewer'], isSuperuser: false },
    { role: 'Custom group', roles: ['FoodOperator'], isSuperuser: false },
    { role: 'Super Admin', roles: [], isSuperuser: true },
  ])('shows subsidy settings to $role', async ({ roles, isSuperuser }) => {
    mockProfile(roles, isSuperuser, [])
    mockSubsidyFeature(true)
    renderWithBranding(
      <SessionMutationContext.Provider value={createSessionMutationScope()}>
        <QueryClientProvider client={createTestQueryClient()}>
          <ProfilePage user={sessionUser} />
        </QueryClientProvider>
      </SessionMutationContext.Provider>,
    )

    expect(
      await screen.findByRole('button', { name: 'تنظیمات یارانه غذا' }),
    ).toBeInTheDocument()
  })

  it('keeps employee creation restricted while subsidy is available', async () => {
    mockProfile(['Employee'])
    mockSubsidyFeature(true)
    renderWithBranding(
      <SessionMutationContext.Provider value={createSessionMutationScope()}>
        <QueryClientProvider client={createTestQueryClient()}>
          <ProfilePage user={sessionUser} />
        </QueryClientProvider>
      </SessionMutationContext.Provider>,
    )

    expect(
      await screen.findByRole('button', { name: 'تنظیمات یارانه غذا' }),
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('button', { name: 'افزودن' }),
    ).not.toBeInTheDocument()
  })
})


async function fillPasswordForm() {
  const user = userEvent.setup()

  await user.click(
    await screen.findByRole('button', {
      name: 'تغییر رمز عبور',
    }),
  )

  const form = screen.getByRole('region', {
    name: 'تغییر رمز عبور',
  })

  await user.type(
    within(form).getByLabelText('رمز فعلی'),
    'TestOld123!',
  )

  await user.type(
    within(form).getByLabelText('رمز جدید', {
      exact: true,
    }),
    'TestNew456!',
  )

  await user.type(
    within(form).getByLabelText('تکرار رمز جدید'),
    'TestNew456!',
  )

  return form
}

function submitRepeatedly(region: HTMLElement) {
  const form = region.querySelector('form')

  if (!form) {
    throw new Error('Form not found')
  }

  act(() => {
    fireEvent.submit(form)
    fireEvent.submit(form)
    fireEvent.submit(form)
  })
}

describe('Employee creation session safety', () => {
  it('blocks duplicate creation and invalidates only the employee cache', async () => {
    mockProfile(['hrFood'])

    const bodies: unknown[] = []

    server.use(
      http.post('*/api/v1/employees', async ({ request }) => {
        bodies.push(await request.json())

        return HttpResponse.json(
          {
            id: 42,
            personnel_number: '10245',
          },
          { status: 201 },
        )
      }),
    )

    const { queryClient } = renderWithQueryClient(
      <ProfilePage user={sessionUser} />,
    )

    queryClient.setQueryDefaults(
      queryKeys.groups.employees,
      { gcTime: 300000 },
    )

    queryClient.setQueryData(
      queryKeys.groups.employees,
      [],
    )

    expect(
      queryClient.getQueryState(
        queryKeys.groups.employees,
      )?.isInvalidated,
    ).toBe(false)

    queryClient.setQueryDefaults(
      queryKeys.groups.list,
      { gcTime: 300000 },
    )

    queryClient.setQueryData(
      queryKeys.groups.list,
      [],
    )

    expect(
      queryClient.getQueryState(
        queryKeys.groups.list,
      )?.isInvalidated,
    ).toBe(false)

    const { form } = await fillCreationForm()

    expect(
      queryClient.getQueryData(
        queryKeys.groups.employees,
      ),
    ).toEqual([])

    expect(
      queryClient.getQueryData(
        queryKeys.groups.list,
      ),
    ).toEqual([])

    submitRepeatedly(form)

    expect(
      await within(form).findByRole('status'),
    ).toHaveTextContent('با موفقیت ایجاد شد')

    expect(bodies).toHaveLength(1)

    expect(
      queryClient.getQueryState(
        queryKeys.groups.employees,
      )?.isInvalidated,
    ).toBe(true)

    expect(
      queryClient.getQueryState(
        queryKeys.groups.list,
      )?.isInvalidated,
    ).toBe(false)

    expect(
      queryClient.getMutationCache().getAll(),
    ).toHaveLength(0)

    expect(
      within(form).getByRole('textbox', {
        name: 'کد ملی',
      }),
    ).toHaveValue('')

    console.info('EMPLOYEE_DUPLICATE_BLOCKED=SUCCESS')
    console.info('EMPLOYEE_TARGETED_INVALIDATION=SUCCESS')
    console.info('EMPLOYEE_NO_SENSITIVE_MUTATION_CACHE=SUCCESS')
  })

  it('does not publish employee creation results after session closure', async () => {
    mockProfile(['hrFood'])

    let requests = 0
    let release!: () => void

    const pending = new Promise<void>(
      resolve => { release = resolve },
    )

    server.use(
      http.post('*/api/v1/employees', async () => {
        requests += 1

        await pending

        return HttpResponse.json(
          { id: 42 },
          { status: 201 },
        )
      }),
    )

    const {
      mutationScope,
      queryClient,
    } = renderWithQueryClient(
      <ProfilePage user={sessionUser} />,
    )

    queryClient.setQueryDefaults(
      queryKeys.groups.employees,
      { gcTime: 300000 },
    )

    queryClient.setQueryData(
      queryKeys.groups.employees,
      [],
    )

    expect(
      queryClient.getQueryState(
        queryKeys.groups.employees,
      )?.isInvalidated,
    ).toBe(false)

    try {
      const { form } = await fillCreationForm()

      expect(
        queryClient.getQueryData(
          queryKeys.groups.employees,
        ),
      ).toEqual([])

      submitRepeatedly(form)

      await waitFor(() => {
        expect(requests).toBe(1)
      })

      await act(async () => {
        mutationScope.close()
        release()

        await new Promise<void>(resolve => {
          setTimeout(resolve, 100)
        })
      })

      expect(
        within(form).queryByRole('status'),
      ).not.toBeInTheDocument()

      expect(
        queryClient.getQueryState(
          queryKeys.groups.employees,
        )?.isInvalidated,
      ).toBe(false)

      console.info('EMPLOYEE_LATE_RESPONSE_REJECTED=SUCCESS')
    } finally {
      release()
    }
  })
})

describe('Password change session safety', () => {
  it('preserves the API contract and blocks duplicate submissions', async () => {
    mockProfile(['Employee'])

    const bodies: unknown[] = []

    server.use(
      http.post(
        '*/api/v1/auth/change-password',
        async ({ request }) => {
          bodies.push(await request.json())

          return HttpResponse.json(sessionUser)
        },
      ),
    )

    const { queryClient } = renderWithQueryClient(
      <ProfilePage user={sessionUser} />,
    )

    const form = await fillPasswordForm()

    submitRepeatedly(form)

    expect(
      await within(form).findByRole('status'),
    ).toHaveTextContent('رمز عبور با موفقیت تغییر کرد')

    expect(bodies).toEqual([
      {
        old_password: 'TestOld123!',
        new_password: 'TestNew456!',
        new_password_confirm: 'TestNew456!',
      },
    ])

    expect(
      queryClient.getMutationCache().getAll(),
    ).toHaveLength(0)

    expect(
      within(form).getByLabelText('رمز فعلی'),
    ).toHaveValue('')

    expect(
      within(form).getByLabelText('رمز جدید', {
        exact: true,
      }),
    ).toHaveValue('')

    expect(
      within(form).getByLabelText('تکرار رمز جدید'),
    ).toHaveValue('')

    console.info('PASSWORD_HTTP_CONTRACT=SUCCESS')
    console.info('PASSWORD_DUPLICATE_BLOCKED=SUCCESS')
    console.info('PASSWORD_NO_SENSITIVE_MUTATION_CACHE=SUCCESS')
  })

  it('rejects password responses after session closure', async () => {
    mockProfile(['Employee'])

    let requests = 0
    let release!: () => void

    const pending = new Promise<void>(
      resolve => { release = resolve },
    )

    server.use(
      http.post(
        '*/api/v1/auth/change-password',
        async () => {
          requests += 1

          await pending

          return HttpResponse.json(sessionUser)
        },
      ),
    )

    const { mutationScope } = renderWithQueryClient(
      <ProfilePage user={sessionUser} />,
    )

    try {
      const form = await fillPasswordForm()

      submitRepeatedly(form)

      await waitFor(() => {
        expect(requests).toBe(1)
      })

      await act(async () => {
        mutationScope.close()
        release()

        await new Promise<void>(resolve => {
          setTimeout(resolve, 100)
        })
      })

      expect(
        within(form).queryByRole('status'),
      ).not.toBeInTheDocument()

      console.info('PASSWORD_LATE_RESPONSE_REJECTED=SUCCESS')
    } finally {
      release()
    }
  })

  it('does not submit a password change in a closed session', async () => {
    mockProfile(['Employee'])

    let requests = 0

    server.use(
      http.post(
        '*/api/v1/auth/change-password',
        () => {
          requests += 1
          return HttpResponse.json(sessionUser)
        },
      ),
    )

    const { mutationScope } = renderWithQueryClient(
      <ProfilePage user={sessionUser} />,
    )

    const form = await fillPasswordForm()

    mutationScope.close()

    submitRepeatedly(form)

    expect(requests).toBe(0)

    console.info('PASSWORD_CLOSED_SESSION_BLOCKED=SUCCESS')
  })
})

describe('Profile password generation safety', () => {
  it('ignores stale authentication errors after a successful password change', async () => {
    const {
      api,
      SESSION_EXPIRED_EVENT,
    } = await import('@/api/client')

    mockProfile(['Employee'])

    let release!: () => void
    let started!: () => void

    let verificationRequests = 0
    let expiredEvents = 0

    const pending = new Promise<void>(
      resolve => { release = resolve },
    )

    const requestStarted = new Promise<void>(
      resolve => { started = resolve },
    )

    const onExpired = () => {
      expiredEvents += 1
    }

    server.use(
      http.get(
        '*/api/v1/password-generation-probe',
        async () => {
          started()

          await pending

          return HttpResponse.json(
            { detail: 'Authentication required' },
            { status: 403 },
          )
        },
      ),

      http.get('*/api/v1/auth/session', () => {
        verificationRequests += 1

        return HttpResponse.json({
          authenticated: false,
        })
      }),

      http.post(
        '*/api/v1/auth/change-password',
        () => HttpResponse.json(sessionUser),
      ),
    )

    window.addEventListener(
      SESSION_EXPIRED_EVENT,
      onExpired,
    )

    try {
      const { mutationScope } =
        renderWithQueryClient(
          <ProfilePage user={sessionUser} />,
        )

      const form = await fillPasswordForm()

      const oldRequest = api(
        '/password-generation-probe',
      )

      const assertion = expect(
        oldRequest,
      ).rejects.toMatchObject({
        status: 403,
      })

      await requestStarted

      submitRepeatedly(form)

      expect(
        await within(form).findByRole('status'),
      ).toHaveTextContent(
        'رمز عبور با موفقیت تغییر کرد',
      )

      release()

      await assertion

      expect(verificationRequests).toBe(0)
      expect(expiredEvents).toBe(0)
      expect(mutationScope.isActive()).toBe(true)

      console.info(
        'PASSWORD_GENERATION_ADVANCED=SUCCESS',
      )
    } finally {
      release()

      window.removeEventListener(
        SESSION_EXPIRED_EVENT,
        onExpired,
      )
    }
  })
})

const importPermissions = ['core.add_customuser', 'core.change_customuser']
const importJob = {
  id: '01a2783f-cf1b-79ef-954a-f047ac050290',
  status: 'pending',
  total_rows: 0,
  processed_rows: 0,
  errors: [] as string[],
  created_at: '2026-12-15T05:00:00Z',
  started_at: null,
  finished_at: null,
}

function importPage(results: (typeof importJob)[]) {
  return HttpResponse.json({ count: results.length, next: null, previous: null, results })
}

async function openExcelImport() {
  const { user } = await openCreationForm()
  await user.click(screen.getByRole('button', { name: 'ورود از اکسل' }))
  return { user, region: screen.getByRole('region', { name: 'ورود گروهی کارکنان' }) }
}

describe('Employee Excel import', () => {
  it.each([
    { roles: ['hrFood'], permissions: ['core.add_customuser'] },
    { roles: ['EmployeeOperator'], permissions: importPermissions },
  ])('does not expose Excel import to unauthorized employee creators', async ({ roles, permissions }) => {
    mockProfile(roles, false, permissions)
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    await openCreationForm()
    expect(screen.queryByRole('button', { name: 'ورود از اکسل' })).not.toBeInTheDocument()
  })

  it.each([false, true])('shows both methods for authorized hrFood or superuser (%s)', async isSuperuser => {
    mockProfile(isSuperuser ? [] : ['hrFood'], isSuperuser, isSuperuser ? [] : importPermissions)
    server.use(http.get('*/api/v1/employee-imports', () => importPage([])))
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    const { user, region } = await openExcelImport()
    expect(await within(region).findByText('هنوز فایلی ارسال نشده است.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'ثبت دستی' }))
    expect(screen.getByRole('button', { name: 'ایجاد کاربر' })).toBeInTheDocument()
  })

  it('selects a dropped workbook, clears it and toggles history', async () => {
    mockProfile(['hrFood'], false, importPermissions)
    server.use(http.get('*/api/v1/employee-imports', () => importPage([])))
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    const { user, region } = await openExcelImport()
    await within(region).findByText('هنوز فایلی ارسال نشده است.')
    const picker = within(region).getByText('انتخاب فایل اکسل')
    const workbook = new File(['test'], 'dropped.xlsx')
    fireEvent.drop(picker, { dataTransfer: { files: [workbook] } })
    expect(within(region).getByText('dropped.xlsx')).toBeInTheDocument()
    expect(within(region).getByRole('button', { name: 'ارسال برای پردازش' })).toBeEnabled()
    await user.click(within(region).getByRole('button', { name: 'حذف فایل' }))
    expect(within(region).queryByText('dropped.xlsx')).not.toBeInTheDocument()
    expect(within(region).getByRole('button', { name: 'ارسال برای پردازش' })).toBeDisabled()
    const history = within(region).getByRole('button', { name: /تاریخچه ورود اکسل/ })
    expect(history).toHaveAttribute('aria-expanded', 'false')
    await user.click(history)
    expect(history).toHaveAttribute('aria-expanded', 'true')
  })

  it('rejects invalid files without submitting them', async () => {
    mockProfile(['hrFood'], false, importPermissions)
    let submissions = 0
    server.use(
      http.get('*/api/v1/employee-imports', () => importPage([])),
      http.post('*/api/v1/employee-imports', () => { submissions += 1; return HttpResponse.json(importJob) }),
    )
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    const { region } = await openExcelImport()
    await within(region).findByText('هنوز فایلی ارسال نشده است.')
    const input = within(region).getByLabelText('انتخاب فایل اکسل')
    fireEvent.change(input, { target: { files: [new File(['test'], 'employees.csv')] } })
    expect(within(region).getByRole('alert')).toHaveTextContent('پسوند xlsx')
    expect(within(region).getByRole('button', { name: 'ارسال برای پردازش' })).toBeDisabled()
    expect(submissions).toBe(0)
  })

  it('submits multipart once, polls to completion and refreshes related caches', async () => {
    mockProfile(['hrFood'], false, importPermissions)

    const { apiClient } = await import('@/api/client')

    let submissions = 0
    let completed = false

    const workbook = new File(['test'], 'employees.xlsx')

    const interceptor = apiClient.interceptors.request.use(config => {
      if (
        config.url === '/employee-imports' &&
        config.method?.toLowerCase() === 'post'
      ) {
        config.adapter = async request => {
          expect(request.data).toBeInstanceOf(FormData)

          const body = request.data as FormData
          const uploaded = body.get('file')

          expect(uploaded).toBe(workbook)
          expect(Array.from(body.keys())).toEqual(['file'])

          submissions += 1

          return {
            data: importJob,
            status: 202,
            statusText: 'Accepted',
            headers: {},
            config: request,
          }
        }
      }

      return config
    })

    try {
      server.use(
        http.get('*/api/v1/employee-imports', () =>
          importPage(submissions ? [completed ? {
            ...importJob,
            status: 'completed',
            total_rows: 2,
            processed_rows: 2,
          } : importJob] : []),
        ),
      )

      const { queryClient } = renderWithQueryClient(
        <ProfilePage user={sessionUser} />,
      )

      queryClient.setQueryDefaults(
        queryKeys.groups.employees,
        { gcTime: 300000 },
      )

      queryClient.setQueryData(queryKeys.groups.employees, [])

      const { user, region } = await openExcelImport()

      await within(region).findByText('هنوز فایلی ارسال نشده است.')

      await user.upload(
        within(region).getByLabelText('انتخاب فایل اکسل'),
        workbook,
      )

      const submit = within(region).getByRole('button', {
        name: 'ارسال برای پردازش',
      })

      act(() => {
        fireEvent.click(submit)
        fireEvent.click(submit)
      })

      expect(
        await within(region).findByText('در صف پردازش'),
      ).toBeInTheDocument()

      expect(submissions).toBe(1)
      expect(queryClient.getMutationCache().getAll()).toHaveLength(0)

      completed = true

      expect(
        await within(region).findByText(
          'پردازش موفق',
          {},
          { timeout: 6500 },
        ),
      ).toBeInTheDocument()

      await waitFor(() => expect(
        queryClient.getQueryState(
          queryKeys.groups.employees,
        )?.isInvalidated,
      ).toBe(true))

      console.info('EMPLOYEE_IMPORT_UPLOAD_ONCE=SUCCESS')
      console.info('EMPLOYEE_IMPORT_POLLING=SUCCESS')
      console.info('EMPLOYEE_IMPORT_CACHE_REFRESH=SUCCESS')
    } finally {
      apiClient.interceptors.request.eject(interceptor)
    }
  }, 10000)

  it('recovers an existing processing job and displays translated row errors', async () => {
    mockProfile(['hrFood'], false, importPermissions)
    let failed = false
    server.use(http.get('*/api/v1/employee-imports', () => importPage([failed ? {
      ...importJob, status: 'failed', errors: ['Employees!2: Duplicate personnel number.'],
    } : { ...importJob, status: 'processing', total_rows: 4 }])))
    renderWithQueryClient(<ProfilePage user={sessionUser} />)
    const { user, region } = await openExcelImport()
    expect(await within(region).findByText('در حال پردازش')).toBeInTheDocument()
    expect(within(region).getByLabelText('انتخاب فایل اکسل')).toBeDisabled()
    expect(within(region).getByText(/ثبت نهایی هنوز تکمیل نشده است/)).toBeInTheDocument()
    failed = true
    await user.click(within(region).getByRole('button', { name: 'به‌روزرسانی وضعیت' }))
    expect(await within(region).findByText('پردازش ناموفق')).toBeInTheDocument()
    await user.click(within(region).getByText(/جزئیات خطا/))
    expect(within(region).getByText(/کد پرسنلی تکراری است/)).toBeInTheDocument()
  })

  it('does not submit after session closure', async () => {
    mockProfile(['hrFood'], false, importPermissions)
    let submissions = 0
    server.use(
      http.get('*/api/v1/employee-imports', () => importPage([])),
      http.post('*/api/v1/employee-imports', () => { submissions += 1; return HttpResponse.json(importJob) }),
    )
    const { mutationScope } = renderWithQueryClient(<ProfilePage user={sessionUser} />)
    const { user, region } = await openExcelImport()
    await within(region).findByText('هنوز فایلی ارسال نشده است.')
    await user.upload(within(region).getByLabelText('انتخاب فایل اکسل'), new File(['test'], 'employees.xlsx'))
    mutationScope.close()
    fireEvent.click(within(region).getByRole('button', { name: 'ارسال برای پردازش' }))
    expect(submissions).toBe(0)
  })
})
