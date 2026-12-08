import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import GroupsPage from '@/pages/GroupsPage'
import type { ManagedGroup } from '@/features/groups/api'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

const base = '*/api/v1'

function setupGroups() {
  let groups: ManagedGroup[] = [
    {
      id: 1,
      name: 'Employee',
      permissions: [],
      is_system: true,
    },
    {
      id: 2,
      name: 'FoodOperator',
      permissions: [10],
      is_system: false,
    },
    {
      id: 3,
      name: 'FoodEditor',
      permissions: [10],
      is_system: false,
    },
  ]

  const requests = {
    groups: 0,
    permissions: 0,
    employees: 0,
    members: 0,
    create: 0,
  }

  server.use(
    http.get(`${base}/groups`, () => {
      requests.groups += 1
      return HttpResponse.json(groups)
    }),

    http.get(`${base}/permissions`, () => {
      requests.permissions += 1

      return HttpResponse.json([
        {
          id: 10,
          app_label: 'food',
          codename: 'add_food',
          name: 'Can add food',
        },
      ])
    }),

    http.get(`${base}/employees`, () => {
      requests.employees += 1

      return HttpResponse.json([
        {
          id: 42,
          personnel_number: '001234',
          first_name: 'Ali',
          last_name: 'Ahmadi',
          is_active: true,
        },
      ])
    }),

    http.get(`${base}/groups/:id/members`, () => {
      requests.members += 1
      return HttpResponse.json([])
    }),

    http.post(`${base}/groups`, async ({ request }) => {
      requests.create += 1

      const payload = await request.json() as {
        name: string
        permissions: number[]
      }

      const created = {
        id: 100 + requests.create,
        name: payload.name,
        permissions: payload.permissions,
        is_system: false,
      }

      groups = [...groups, created]

      return HttpResponse.json(created, {
        status: 201,
      })
    }),
  )

  return requests
}

async function openGroups() {
  const requests = setupGroups()
  const user = userEvent.setup()

  const view = renderWithQueryClient(<GroupsPage />)

  await screen.findByText('FoodOperator')

  return {
    ...view,
    requests,
    user,
  }
}

function groupRow(name: string) {
  const row = screen.getByText(name).closest('article')

  if (!row) {
    throw new Error(`Group row not found: ${name}`)
  }

  return within(row)
}

describe('Groups HTTP request baseline', () => {
  it('measures initial group loading', async () => {
    const { requests } = await openGroups()

    expect(requests).toEqual({
      groups: 1,
      permissions: 1,
      employees: 0,
      members: 0,
      create: 0,
    })

    console.info(
      'BASELINE_GROUPS_INITIAL=' +
      JSON.stringify(requests),
    )
  })

  it('measures manual refresh', async () => {
    const { requests, user } = await openGroups()

    await user.click(
      screen.getByRole('button', {
        name: 'تازه‌سازی',
      }),
    )

    await screen.findByText('FoodOperator')

    expect(requests).toEqual({
      groups: 2,
      permissions: 2,
      employees: 0,
      members: 0,
      create: 0,
    })

    console.info(
      'BASELINE_GROUPS_REFRESH=' +
      JSON.stringify(requests),
    )
  })

  it('measures creating one custom group', async () => {
    const { requests, user } = await openGroups()

    await user.type(
      screen.getByRole('textbox', {
        name: 'نام گروه جدید',
      }),
      'ReportOperator',
    )

    await user.click(
      screen.getByRole('checkbox', {
        name: /Can add food/,
      }),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'ایجاد گروه',
      }),
    )

    await screen.findByText('ReportOperator')

    expect(requests).toEqual({
      groups: 2,
      permissions: 1,
      employees: 0,
      members: 0,
      create: 1,
    })

    console.info(
      'OPTIMIZED_GROUPS_CREATE=' +
      JSON.stringify(requests),
    )
  })

  it('measures switching between custom groups five times', async () => {
    const { requests, user } = await openGroups()

    const names = [
      'FoodOperator',
      'FoodEditor',
      'FoodOperator',
      'FoodEditor',
      'FoodOperator',
    ]

    for (const [index, name] of names.entries()) {
      await user.click(
        groupRow(name).getByRole('button', {
          name: 'مشاهده اعضا',
        }),
      )

      await screen.findByRole('searchbox', {
        name: /جست‌وجوی کاربر/,
      })

      await waitFor(() => {
        expect(requests.members).toBe(index + 1)
        expect(requests.employees).toBe(1)
      })
    }

    expect(requests).toEqual({
      groups: 1,
      permissions: 1,
      employees: 1,
      members: 5,
      create: 0,
    })

    console.info(
      'OPTIMIZED_GROUPS_FIVE_SWITCHES=' +
      JSON.stringify(requests),
    )
  })

  it('measures opening a system group', async () => {
    const { requests, user } = await openGroups()

    await user.click(
      groupRow('Employee').getByRole('button', {
        name: 'مشاهده اعضا',
      }),
    )

    await screen.findByText(
      'عضویت در گروه‌های سیستمی از این بخش قابل تغییر نیست.',
    )

    expect(requests).toEqual({
      groups: 1,
      permissions: 1,
      employees: 0,
      members: 1,
      create: 0,
    })

    console.info(
      'BASELINE_GROUPS_SYSTEM_MEMBERS=' +
      JSON.stringify(requests),
    )
  })
})

describe('Group member selection isolation', () => {
  it('clears selected employees when switching groups', async () => {
    const { user, requests } = await openGroups()

    await user.click(
      groupRow('FoodOperator').getByRole('button', {
        name: 'مشاهده اعضا',
      }),
    )

    await user.type(
      await screen.findByRole('searchbox', {
        name: /جست‌وجوی کاربر/,
      }),
      '001234',
    )

    await user.click(
      await screen.findByRole('button', {
        name: /001234.*Ali Ahmadi/,
      }),
    )

    expect(
      screen.getByRole('button', {
        name: 'افزودن به گروه',
      }),
    ).toBeEnabled()

    await user.click(
      groupRow('FoodEditor').getByRole('button', {
        name: 'مشاهده اعضا',
      }),
    )

    await waitFor(() => {
      expect(requests.members).toBe(2)

      expect(
        screen.getByRole('searchbox', {
          name: /جست‌وجوی کاربر/,
        }),
      ).toHaveValue('')
    })

    expect(
      screen.getByRole('button', {
        name: 'افزودن به گروه',
      }),
    ).toBeDisabled()

    expect(
      screen.queryByRole('button', {
        name: /001234.*Ali Ahmadi/,
      }),
    ).not.toBeInTheDocument()

    expect(requests.employees).toBe(1)

    console.info(
      'GROUP_MEMBER_SELECTION_ISOLATION=SUCCESS',
    )
  })
})

describe('Debounced group member search', () => {
  it('hides outdated candidates immediately after search changes', async () => {
    const { user, requests } = await openGroups()

    await user.click(
      groupRow('FoodOperator').getByRole('button', {
        name: 'مشاهده اعضا',
      }),
    )

    const search = await screen.findByRole(
      'searchbox',
      {
        name: /جست‌وجوی کاربر/,
      },
    )

    await user.type(search, '001234')

    const candidate = await screen.findByRole(
      'button',
      {
        name: /001234.*Ali Ahmadi/,
      },
    )

    await user.click(candidate)

    expect(
      screen.getByRole('button', {
        name: 'افزودن به گروه',
      }),
    ).toBeEnabled()

    await user.clear(search)

    expect(
      screen.queryByRole('button', {
        name: /001234.*Ali Ahmadi/,
      }),
    ).not.toBeInTheDocument()

    expect(
      screen.getByRole('button', {
        name: 'افزودن به گروه',
      }),
    ).toBeDisabled()

    await user.type(search, 'unknown-person')

    expect(
      screen.queryByRole('button', {
        name: /001234.*Ali Ahmadi/,
      }),
    ).not.toBeInTheDocument()

    await waitFor(() => {
      expect(
        screen.queryByText('در حال جست‌وجو…'),
      ).not.toBeInTheDocument()
    })

    expect(requests.employees).toBe(1)
    expect(requests.members).toBe(1)

    console.info(
      'GROUP_SEARCH_STALE_CANDIDATES_HIDDEN=SUCCESS',
    )
  })

  it('searches by name and personnel number without additional HTTP requests', async () => {
    const { user, requests } = await openGroups()

    await user.click(
      groupRow('FoodOperator').getByRole('button', {
        name: 'مشاهده اعضا',
      }),
    )

    const search = await screen.findByRole(
      'searchbox',
      {
        name: /جست‌وجوی کاربر/,
      },
    )

    for (const term of [
      '001234',
      'Ali',
      'Ahmadi',
      'ali ahmadi',
      '001',
    ]) {
      await user.clear(search)

      await user.type(search, term)

      expect(
        await screen.findByRole('button', {
          name: /001234.*Ali Ahmadi/,
        }),
      ).toBeInTheDocument()
    }

    expect(requests).toEqual({
      groups: 1,
      permissions: 1,
      employees: 1,
      members: 1,
      create: 0,
    })

    console.info(
      'GROUP_SEARCH_NO_EXTRA_HTTP=SUCCESS',
    )
  })
})

async function fillGroupCreation(
  user: ReturnType<typeof userEvent.setup>,
  name = 'SafetyGroup',
) {
  await user.type(
    screen.getByRole('textbox', {
      name: 'نام گروه جدید',
    }),
    name,
  )

  await user.click(
    screen.getByRole('checkbox', {
      name: /Can add food/,
    }),
  )

  const form = screen.getByRole('button', {
    name: 'ایجاد گروه',
  }).closest('form')

  if (!form) {
    throw new Error('Group creation form not found')
  }

  return form
}

describe('Group mutation UI safety', () => {
  it('blocks duplicate submissions while group creation is pending', async () => {
    const { user, queryClient } = await openGroups()

    let calls = 0
    let release!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.post(`${base}/groups`, async () => {
        calls += 1
        await pending

        return HttpResponse.json(
          {
            id: 101,
            name: 'SafetyGroup',
            permissions: [10],
            is_system: false,
          },
          { status: 201 },
        )
      }),
    )

    try {
      const form = await fillGroupCreation(user)

      await act(async () => {
        fireEvent.submit(form)
        fireEvent.submit(form)
        fireEvent.submit(form)
      })

      await waitFor(() => {
        expect(calls).toBe(1)
        expect(queryClient.isMutating()).toBe(1)
      })

      expect(
        screen.getByRole('textbox', {
          name: 'نام گروه جدید',
        }),
      ).toBeDisabled()

      release()

      await waitFor(() => {
        expect(queryClient.isMutating()).toBe(0)
      })

      expect(calls).toBe(1)

      expect(
        screen.getByRole('textbox', {
          name: 'نام گروه جدید',
        }),
      ).toHaveValue('')

      console.info(
        'GROUP_DUPLICATE_SUBMISSION_BLOCKED=SUCCESS',
      )
    } finally {
      release()
    }
  })

  it('blocks member changes while another group mutation is pending', async () => {
    const { user, queryClient } = await openGroups()

    let createCalls = 0
    let memberCalls = 0
    let release!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.post(`${base}/groups`, async () => {
        createCalls += 1

        await pending

        return HttpResponse.json(
          {
            id: 101,
            name: 'SafetyGroup',
            permissions: [10],
            is_system: false,
          },
          { status: 201 },
        )
      }),

      http.post(`${base}/groups/2/members`, () => {
        memberCalls += 1

        return HttpResponse.json({
          group_id: 2,
          user_id: 42,
          added: true,
        })
      }),
    )

    try {
      await user.click(
        groupRow('FoodOperator').getByRole('button', {
          name: 'مشاهده اعضا',
        }),
      )

      await user.type(
        await screen.findByRole('searchbox', {
          name: /جست‌وجوی کاربر/,
        }),
        '001234',
      )

      await user.click(
        await screen.findByRole('button', {
          name: /001234.*Ali Ahmadi/,
        }),
      )

      const addButton = screen.getByRole('button', {
        name: 'افزودن به گروه',
      })

      expect(addButton).toBeEnabled()

      const form = await fillGroupCreation(user)

      await act(async () => {
        fireEvent.submit(form)
      })

      await waitFor(() => {
        expect(createCalls).toBe(1)
        expect(queryClient.isMutating()).toBe(1)
      })

      expect(addButton).toBeDisabled()

      await user.click(addButton)

      expect(memberCalls).toBe(0)

      expect(
        groupRow('FoodEditor').getByRole('button', {
          name: 'مشاهده اعضا',
        }),
      ).toBeDisabled()

      release()

      await waitFor(() => {
        expect(queryClient.isMutating()).toBe(0)
      })

      expect(memberCalls).toBe(0)
      expect(addButton).toBeEnabled()

      console.info(
        'GROUP_CROSS_MUTATION_LOCK=SUCCESS',
      )
    } finally {
      release()
    }
  })

  it('preserves form values when group creation fails', async () => {
    const { user, queryClient } = await openGroups()

    let calls = 0

    server.use(
      http.post(`${base}/groups`, () => {
        calls += 1

        return HttpResponse.json(
          { detail: 'ایجاد گروه آزمایشی ناموفق بود' },
          { status: 503 },
        )
      }),
    )

    const form = await fillGroupCreation(user)

    await act(async () => {
      fireEvent.submit(form)
    })

    await screen.findByText(
      'ایجاد گروه آزمایشی ناموفق بود',
    )

    await waitFor(() => {
      expect(queryClient.isMutating()).toBe(0)
    })

    expect(
      screen.getByRole('textbox', {
        name: 'نام گروه جدید',
      }),
    ).toHaveValue('SafetyGroup')

    expect(
      screen.getByRole('checkbox', {
        name: /Can add food/,
      }),
    ).toBeChecked()

    expect(
      screen.getByRole('button', {
        name: 'ایجاد گروه',
      }),
    ).toBeEnabled()

    expect(calls).toBe(1)

    console.info(
      'GROUP_FAILED_CREATION_FORM_PRESERVED=SUCCESS',
    )
  })

  it('preserves the successful write when refreshing groups fails', async () => {
    const { user, requests, queryClient } =
      await openGroups()

    server.use(
      http.get(`${base}/groups`, () =>
        HttpResponse.json(
          { detail: 'تازه‌سازی گروه‌ها ناموفق بود' },
          { status: 503 },
        ),
      ),
    )

    const form = await fillGroupCreation(user)

    await act(async () => {
      fireEvent.submit(form)
    })

    await screen.findByText(
      'تازه‌سازی گروه‌ها ناموفق بود',
    )

    await waitFor(() => {
      expect(queryClient.isMutating()).toBe(0)
    })

    expect(requests.create).toBe(1)

    expect(
      screen.getByText('FoodOperator'),
    ).toBeInTheDocument()

    expect(
      screen.getByRole('textbox', {
        name: 'نام گروه جدید',
      }),
    ).toHaveValue('')

    expect(
      screen.getByRole('button', {
        name: 'ایجاد گروه',
      }),
    ).toBeDisabled()

    console.info(
      'GROUP_SUCCESSFUL_WRITE_REFRESH_FAILURE=SUCCESS',
    )
  })

  it('does not publish late mutation results after session closure', async () => {
    const {
      user,
      requests,
      queryClient,
      mutationScope,
    } = await openGroups()

    let calls = 0
    let release!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.post(`${base}/groups`, async () => {
        calls += 1

        await pending

        return HttpResponse.json(
          {
            id: 101,
            name: 'SafetyGroup',
            permissions: [10],
            is_system: false,
          },
          { status: 201 },
        )
      }),
    )

    try {
      const form = await fillGroupCreation(user)

      await act(async () => {
        fireEvent.submit(form)
      })

      await waitFor(() => {
        expect(calls).toBe(1)
      })

      await act(async () => {
        mutationScope.close()
        release()
      })

      await waitFor(() => {
        expect(queryClient.isMutating()).toBe(0)
      })

      expect(requests.groups).toBe(1)
      expect(requests.permissions).toBe(1)

      expect(
        screen.getByRole('textbox', {
          name: 'نام گروه جدید',
        }),
      ).toHaveValue('SafetyGroup')

      console.info(
        'GROUP_SESSION_LIFECYCLE_SAFETY=SUCCESS',
      )
    } finally {
      release()
    }
  })

  it('removes the deleted group and its open members panel', async () => {
    const { user, queryClient } = await openGroups()

    let deleteCalls = 0

    server.use(
      http.delete(`${base}/groups/2`, () => {
        deleteCalls += 1

        return new HttpResponse(null, {
          status: 204,
        })
      }),

      http.get(`${base}/groups`, () =>
        HttpResponse.json([
          {
            id: 1,
            name: 'Employee',
            permissions: [],
            is_system: true,
          },
          {
            id: 3,
            name: 'FoodEditor',
            permissions: [10],
            is_system: false,
          },
        ]),
      ),
    )

    await user.click(
      groupRow('FoodOperator').getByRole('button', {
        name: 'مشاهده اعضا',
      }),
    )

    await screen.findByRole('searchbox', {
      name: /جست‌وجوی کاربر/,
    })

    await user.click(
      groupRow('FoodOperator').getByRole('button', {
        name: 'حذف گروه',
      }),
    )

    await user.click(
      groupRow('FoodOperator').getByRole('button', {
        name: 'تأیید حذف',
      }),
    )

    await waitFor(() => {
      expect(
        screen.queryByText('FoodOperator'),
      ).not.toBeInTheDocument()

      expect(queryClient.isMutating()).toBe(0)
    })

    expect(
      screen.queryByRole('searchbox', {
        name: /جست‌وجوی کاربر/,
      }),
    ).not.toBeInTheDocument()

    expect(
      screen.getByText('FoodEditor'),
    ).toBeInTheDocument()

    expect(deleteCalls).toBe(1)

    expect(
      queryClient.getQueryState(
        queryKeys.groups.members(2),
      ),
    ).toBeUndefined()

    console.info(
      'GROUP_DELETE_OPEN_PANEL_SAFETY=SUCCESS',
    )
  })
})
