import { deferred as membershipDeferred } from '@tests/support/deferred'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithQueryClient } from '@tests/support/queryClient'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'

import GroupMembersPanel from '@/features/groups/components/GroupMembersPanel'
import type { ManagedGroup } from '@/features/groups/api'
import { server } from '@tests/support/server'

const customGroup: ManagedGroup = {
  id: 2,
  name: 'FoodOperator',
  permissions: [],
  is_system: false,
}

const employee = {
  id: 42,
  personnel_number: '001234',
  first_name: 'Ali',
  last_name: 'Ahmadi',
  is_active: true,
}

const member = {
  id: 42,
  username: '001234',
  first_name: 'Ali',
  last_name: 'Ahmadi',
  is_active: true,
}

describe('GroupMembersPanel', () => {
  it('shows existing members', async () => {
    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json([member])
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json([employee])
      ),
    )

    renderWithQueryClient(<GroupMembersPanel group={customGroup} />)

    expect(
      await screen.findByText('Ali Ahmadi')
    ).toBeInTheDocument()

    expect(screen.getByText('001234')).toBeInTheDocument()

    expect(
      screen.getByRole('button', { name: 'حذف عضویت' })
    ).toBeInTheDocument()
  })

  it('searches by personnel number and adds the numeric user id', async () => {
    let members: typeof member[] = []
    const addSpy = vi.fn()

    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json(members)
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json([employee])
      ),
      http.post('*/api/v1/groups/2/members', async ({ request }) => {
        const payload = await request.json()
        addSpy(payload)
        members = [member]

        return HttpResponse.json({
          group_id: 2,
          user_id: 42,
          added: true,
        })
      }),
    )

    renderWithQueryClient(<GroupMembersPanel group={customGroup} />)

    const user = userEvent.setup()

    const search = await screen.findByRole('searchbox', {
      name: /جست‌وجوی کاربر/,
    })

    await user.type(search, '001234')

    await user.click(
      await screen.findByRole('button', {
        name: /001234.*Ali Ahmadi/,
      })
    )

    await user.click(
      screen.getByRole('button', { name: 'افزودن به گروه' })
    )

    await waitFor(() => {
      expect(addSpy).toHaveBeenCalledWith({ user_id: 42 })
    })

    expect(
      await screen.findByText('Ali Ahmadi')
    ).toBeInTheDocument()
  })

  it('removes membership without deleting the employee', async () => {
    let members: typeof member[] = [member]
    const removeSpy = vi.fn()

    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json(members)
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json([employee])
      ),
      http.delete('*/api/v1/groups/2/members/42', () => {
        removeSpy()
        members = []
        return new HttpResponse(null, { status: 204 })
      }),
    )

    renderWithQueryClient(<GroupMembersPanel group={customGroup} />)

    const user = userEvent.setup()

    await screen.findByText('Ali Ahmadi')

    await user.click(
      screen.getByRole('button', { name: 'حذف عضویت' })
    )

    await waitFor(() => {
      expect(removeSpy).toHaveBeenCalledTimes(1)
    })

    expect(
      await screen.findByText('این گروه عضوی ندارد.')
    ).toBeInTheDocument()
  })

  it('keeps system groups read-only', async () => {
    const employeeRequest = vi.fn()

    server.use(
      http.get('*/api/v1/groups/1/members', () =>
        HttpResponse.json([member])
      ),
      http.get('*/api/v1/employees', () => {
        employeeRequest()
        return HttpResponse.json([employee])
      }),
    )

    renderWithQueryClient(
      <GroupMembersPanel
        group={{
          id: 1,
          name: 'Employee',
          permissions: [],
          is_system: true,
        }}
      />
    )

    expect(
      await screen.findByText('Ali Ahmadi')
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('button', { name: 'حذف عضویت' })
    ).not.toBeInTheDocument()

    expect(
      screen.queryByRole('button', { name: 'افزودن به گروه' })
    ).not.toBeInTheDocument()

    expect(employeeRequest).not.toHaveBeenCalled()
  })

  it('shows an error when adding a member fails', async () => {
    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json([])
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json([employee])
      ),
      http.post('*/api/v1/groups/2/members', () =>
        HttpResponse.json(
          { detail: 'Membership update denied.' },
          { status: 400 },
        )
      ),
    )

    renderWithQueryClient(<GroupMembersPanel group={customGroup} />)

    const user = userEvent.setup()

    await user.type(
      await screen.findByRole('searchbox', {
        name: /جست‌وجوی کاربر/,
      }),
      '001234'
    )

    await user.click(
      await screen.findByRole('button', {
        name: /001234.*Ali Ahmadi/,
      })
    )

    await user.click(
      screen.getByRole('button', { name: 'افزودن به گروه' })
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Membership update denied.'
    )
  })
})


describe('GroupMembersPanel partial loading failure', () => {
  it('shows existing members when the employee list fails', async () => {
    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json([member])
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json(
          { detail: 'Employee service unavailable.' },
          { status: 503 },
        )
      ),
    )

    renderWithQueryClient(<GroupMembersPanel group={customGroup} />)

    expect(
      await screen.findByText('Ali Ahmadi')
    ).toBeInTheDocument()

    expect(
      screen.getByText('001234')
    ).toBeInTheDocument()

    expect(
      await screen.findByRole('alert')
    ).toHaveTextContent(
      'اعضای گروه دریافت شدند، اما فهرست کارکنان بارگذاری نشد.'
    )
  })
})


describe('GroupMembersPanel membership safety', () => {
  it('blocks membership changes when loading members fails', async () => {
    const addSpy = vi.fn()
    const removeSpy = vi.fn()

    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json(
          { detail: 'Member service unavailable.' },
          { status: 503 },
        )
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json([employee])
      ),
      http.post('*/api/v1/groups/2/members', () => {
        addSpy()
        return HttpResponse.json({ added: true })
      }),
      http.delete('*/api/v1/groups/2/members/42', () => {
        removeSpy()
        return new HttpResponse(null, { status: 204 })
      }),
    )

    renderWithQueryClient(<GroupMembersPanel group={customGroup} />)

    expect(
      await screen.findByText(
        'دریافت اعضای گروه ناموفق بود. تغییر عضویت امکان‌پذیر نیست.'
      )
    ).toBeInTheDocument()

    expect(
      screen.getByRole('alert')
    ).toHaveTextContent('Member service unavailable.')

    expect(
      screen.queryByRole('button', { name: 'افزودن به گروه' })
    ).not.toBeInTheDocument()

    expect(
      screen.queryByRole('button', { name: 'حذف عضویت' })
    ).not.toBeInTheDocument()

    expect(
      screen.queryByRole('searchbox')
    ).not.toBeInTheDocument()

    expect(addSpy).not.toHaveBeenCalled()
    expect(removeSpy).not.toHaveBeenCalled()
  })
})



async function selectAssignableEmployee() {
  const search = await screen.findByRole('searchbox', {
    name: /جست‌وجوی کاربر/,
  })

  fireEvent.change(search, {
    target: { value: '001234' },
  })

  const candidate = await screen.findByRole('button', {
    name: /001234.*Ali Ahmadi/,
  })

  fireEvent.click(candidate)

  expect(candidate).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  const addButton = screen.getByRole('button', {
    name: 'افزودن به گروه',
  })

  expect(addButton).toBeEnabled()

  return { search, candidate, addButton }
}

describe('Group member extended operation safety', () => {
  it('limits matching employees to twenty results', async () => {
    let employeeRequests = 0

    const employees = Array.from(
      { length: 30 },
      (_, index) => ({
        ...employee,
        id: index + 100,
        personnel_number: String(2000 + index),
        first_name: 'SearchProbe',
        last_name: String(index),
      }),
    )

    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json([]),
      ),
      http.get('*/api/v1/employees', () => {
        employeeRequests += 1
        return HttpResponse.json(employees)
      }),
    )

    renderWithQueryClient(
      <GroupMembersPanel group={customGroup} />,
    )

    fireEvent.change(
      await screen.findByRole('searchbox'),
      {
        target: { value: 'SearchProbe' },
      },
    )

    await waitFor(() => {
      expect(
        screen.getAllByRole('button', {
          name: /SearchProbe/,
        }),
      ).toHaveLength(20)
    })

    expect(employeeRequests).toBe(1)

    expect(
      screen.queryByRole('button', {
        name: /2020.*SearchProbe/,
      }),
    ).not.toBeInTheDocument()

    console.info('GROUP_MEMBER_RESULT_LIMIT=SUCCESS')
  })

  it('excludes existing members before applying the search limit', async () => {
    const employees = Array.from(
      { length: 25 },
      (_, index) => ({
        ...employee,
        id: index + 100,
        personnel_number: String(3000 + index),
        first_name: 'MemberProbe',
        last_name: String(index),
      }),
    )

    const existing = {
      ...member,
      id: 100,
      username: '3000',
      first_name: 'MemberProbe',
      last_name: '0',
    }

    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json([existing]),
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json(employees),
      ),
    )

    renderWithQueryClient(
      <GroupMembersPanel group={customGroup} />,
    )

    fireEvent.change(
      await screen.findByRole('searchbox'),
      {
        target: { value: 'MemberProbe' },
      },
    )

    await waitFor(() => {
      expect(
        screen.getAllByRole('button', {
          name: /MemberProbe/,
        }),
      ).toHaveLength(20)
    })

    expect(
      screen.queryByRole('button', {
        name: /3000.*MemberProbe/,
      }),
    ).not.toBeInTheDocument()

    expect(
      screen.getByRole('button', {
        name: /3020.*MemberProbe/,
      }),
    ).toBeInTheDocument()

    console.info('GROUP_EXISTING_MEMBER_EXCLUDED=SUCCESS')
  })

  it('blocks duplicate add submissions while a request is pending', async () => {
    const response = membershipDeferred()
    const addSpy = vi.fn()

    let members: typeof member[] = []

    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json(members),
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json([employee]),
      ),
      http.post('*/api/v1/groups/2/members', async ({ request }) => {
        addSpy(await request.json())

        await response.promise

        members = [member]

        return HttpResponse.json({
          group_id: 2,
          user_id: 42,
          added: true,
        })
      }),
    )

    renderWithQueryClient(
      <GroupMembersPanel group={customGroup} />,
    )

    const { addButton, search } =
      await selectAssignableEmployee()

    try {
      act(() => {
        fireEvent.click(addButton)
        fireEvent.click(addButton)
      })

      await waitFor(() => {
        expect(addSpy).toHaveBeenCalledTimes(1)
      })

      expect(addButton).toBeDisabled()
      expect(search).toBeDisabled()

      await act(async () => {
        response.resolve()
      })

      await screen.findByText('Ali Ahmadi')

      await waitFor(() => {
        expect(search).toHaveValue('')
        expect(search).toBeEnabled()
      })

      expect(addSpy).toHaveBeenCalledExactlyOnceWith({
        user_id: 42,
      })

      console.info('GROUP_DUPLICATE_ADD_BLOCKED=SUCCESS')
    } finally {
      response.resolve()
    }
  })

  it('blocks duplicate remove submissions while a request is pending', async () => {
    const response = membershipDeferred()
    const removeSpy = vi.fn()

    let members: typeof member[] = [member]

    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json(members),
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json([employee]),
      ),
      http.delete('*/api/v1/groups/2/members/42', async () => {
        removeSpy()

        await response.promise

        members = []

        return new HttpResponse(null, {
          status: 204,
        })
      }),
    )

    renderWithQueryClient(
      <GroupMembersPanel group={customGroup} />,
    )

    const removeButton = await screen.findByRole('button', {
      name: 'حذف عضویت',
    })

    try {
      act(() => {
        fireEvent.click(removeButton)
        fireEvent.click(removeButton)
      })

      await waitFor(() => {
        expect(removeSpy).toHaveBeenCalledTimes(1)
      })

      expect(removeButton).toBeDisabled()

      await act(async () => {
        response.resolve()
      })

      expect(
        await screen.findByText('این گروه عضوی ندارد.'),
      ).toBeInTheDocument()

      expect(removeSpy).toHaveBeenCalledTimes(1)

      console.info('GROUP_DUPLICATE_REMOVE_BLOCKED=SUCCESS')
    } finally {
      response.resolve()
    }
  })

  it('blocks removing another member while adding an employee', async () => {
    const response = membershipDeferred()
    const addSpy = vi.fn()
    const removeSpy = vi.fn()

    const existing = {
      ...member,
      id: 99,
      username: '009999',
      first_name: 'Existing',
      last_name: 'Member',
    }

    let members = [existing]

    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json(members),
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json([employee]),
      ),
      http.post('*/api/v1/groups/2/members', async ({ request }) => {
        addSpy(await request.json())

        await response.promise

        members = [...members, member]

        return HttpResponse.json({
          group_id: 2,
          user_id: 42,
          added: true,
        })
      }),
      http.delete('*/api/v1/groups/2/members/99', () => {
        removeSpy()

        return new HttpResponse(null, {
          status: 204,
        })
      }),
    )

    renderWithQueryClient(
      <GroupMembersPanel group={customGroup} />,
    )

    const { addButton } =
      await selectAssignableEmployee()

    const removeButton = screen.getByRole('button', {
      name: 'حذف عضویت',
    })

    try {
      act(() => {
        fireEvent.click(addButton)
        fireEvent.click(removeButton)
      })

      await waitFor(() => {
        expect(addSpy).toHaveBeenCalledTimes(1)
      })

      expect(removeButton).toBeDisabled()

      fireEvent.click(removeButton)

      expect(removeSpy).not.toHaveBeenCalled()

      await act(async () => {
        response.resolve()
      })

      await screen.findByText('Ali Ahmadi')

      await waitFor(() => {
        expect(
          screen.getAllByRole('button', {
            name: 'حذف عضویت',
          }),
        ).toHaveLength(2)

        expect(removeButton).toBeEnabled()
      })

      expect(removeSpy).not.toHaveBeenCalled()

      console.info('GROUP_ADD_REMOVE_SERIALIZED=SUCCESS')
    } finally {
      response.resolve()
    }
  })

  it('preserves the selected employee after an add failure and permits retry', async () => {
    const addSpy = vi.fn()

    let members: typeof member[] = []

    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json(members),
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json([employee]),
      ),
      http.post('*/api/v1/groups/2/members', async ({ request }) => {
        addSpy(await request.json())

        if (addSpy.mock.calls.length === 1) {
          return HttpResponse.json(
            { detail: 'Temporary add failure' },
            { status: 400 },
          )
        }

        members = [member]

        return HttpResponse.json({
          group_id: 2,
          user_id: 42,
          added: true,
        })
      }),
    )

    renderWithQueryClient(
      <GroupMembersPanel group={customGroup} />,
    )

    const { addButton, search, candidate } =
      await selectAssignableEmployee()

    fireEvent.click(addButton)

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent('Temporary add failure')

    await waitFor(() => {
      expect(addButton).toBeEnabled()
    })

    expect(search).toHaveValue('001234')

    expect(candidate).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    expect(addSpy).toHaveBeenCalledTimes(1)

    fireEvent.click(addButton)

    await screen.findByText('Ali Ahmadi')

    await waitFor(() => {
      expect(search).toHaveValue('')
    })

    expect(addSpy.mock.calls).toEqual([
      [{ user_id: 42 }],
      [{ user_id: 42 }],
    ])

    expect(
      screen.queryByRole('alert'),
    ).not.toBeInTheDocument()

    console.info('GROUP_ADD_RETRY_RECOVERY=SUCCESS')
  })

  it('preserves membership after a failed removal and permits retry', async () => {
    const removeSpy = vi.fn()

    let members: typeof member[] = [member]

    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json(members),
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json([employee]),
      ),
      http.delete('*/api/v1/groups/2/members/42', () => {
        removeSpy()

        if (removeSpy.mock.calls.length === 1) {
          return HttpResponse.json(
            { detail: 'Temporary remove failure' },
            { status: 400 },
          )
        }

        members = []

        return new HttpResponse(null, {
          status: 204,
        })
      }),
    )

    renderWithQueryClient(
      <GroupMembersPanel group={customGroup} />,
    )

    const removeButton = await screen.findByRole('button', {
      name: 'حذف عضویت',
    })

    fireEvent.click(removeButton)

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent('Temporary remove failure')

    expect(
      screen.getByText('Ali Ahmadi'),
    ).toBeInTheDocument()

    await waitFor(() => {
      expect(removeButton).toBeEnabled()
    })

    expect(removeSpy).toHaveBeenCalledTimes(1)

    fireEvent.click(removeButton)

    expect(
      await screen.findByText('این گروه عضوی ندارد.'),
    ).toBeInTheDocument()

    expect(removeSpy).toHaveBeenCalledTimes(2)

    expect(
      screen.queryByRole('alert'),
    ).not.toBeInTheDocument()

    console.info('GROUP_REMOVE_RETRY_RECOVERY=SUCCESS')
  })

  it('does not publish an old membership error into another group', async () => {
    const response = membershipDeferred()
    const oldGroupSpy = vi.fn()
    const newGroupSpy = vi.fn()

    const anotherGroup: ManagedGroup = {
      ...customGroup,
      id: 3,
      name: 'AnotherGroup',
    }

    server.use(
      http.get('*/api/v1/groups/2/members', () =>
        HttpResponse.json([]),
      ),
      http.get('*/api/v1/groups/3/members', () =>
        HttpResponse.json([]),
      ),
      http.get('*/api/v1/employees', () =>
        HttpResponse.json([employee]),
      ),
      http.post('*/api/v1/groups/2/members', async () => {
        oldGroupSpy()

        await response.promise

        return HttpResponse.json(
          { detail: 'Previous group failure' },
          { status: 400 },
        )
      }),
      http.post('*/api/v1/groups/3/members', () => {
        newGroupSpy()

        return HttpResponse.json({
          group_id: 3,
          user_id: 42,
          added: true,
        })
      }),
    )

    function GroupNavigationHarness() {
      const [group, setGroup] = useState(customGroup)

      return (
        <>
          <button
            type="button"
            onClick={() => setGroup(anotherGroup)}
          >
            Switch test group
          </button>

          <GroupMembersPanel group={group} />
        </>
      )
    }

    const { mutationScope } = renderWithQueryClient(
      <GroupNavigationHarness />,
    )

    const { addButton } =
      await selectAssignableEmployee()

    try {
      fireEvent.click(addButton)

      await waitFor(() => {
        expect(oldGroupSpy).toHaveBeenCalledTimes(1)
      })

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Switch test group',
        }),
      )

      expect(mutationScope.isActive()).toBe(true)

      expect(
        screen.getByRole('heading', {
          name: /AnotherGroup/,
        }),
      ).toBeInTheDocument()

      const newSearch =
        await screen.findByRole('searchbox')

      expect(newSearch).toHaveValue('')

      expect(
        screen.getByRole('button', {
          name: /افزودن به گروه|در حال ذخیره/,
        }),
      ).toBeDisabled()

      await act(async () => {
        response.resolve()
      })

      await waitFor(() => {
        expect(newSearch).toBeEnabled()
      })

      expect(
        screen.queryByRole('alert'),
      ).not.toBeInTheDocument()

      expect(newSearch).toHaveValue('')

      expect(oldGroupSpy).toHaveBeenCalledTimes(1)
      expect(newGroupSpy).not.toHaveBeenCalled()
      expect(mutationScope.isActive()).toBe(true)

      console.info('GROUP_PENDING_SWITCH_ISOLATION=SUCCESS')
    } finally {
      response.resolve()
    }
  })
})
