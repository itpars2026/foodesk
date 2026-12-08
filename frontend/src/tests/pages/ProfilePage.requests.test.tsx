import { useState } from 'react'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { User } from '@/api/types'
import { queryKeys } from '@/app/queryKeys'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'
import ProfilePage from '@/pages/ProfilePage'

const authenticatedUser: User = {
  id: 1,
  username: '1001',
  first_name: 'Test',
  last_name: 'Employee',
  is_active: true,
  is_superuser: false,
  must_change_password: false,
  roles: ['Employee'],
  permissions: [],
}

const profile = {
  personnel_number: '1001',
  building: 1,
  building_number: '21001',
  department: 2,
  department_number: '101',
}

const options = {
  buildings: [
    { id: 1, number: '21001' },
    { id: 3, number: '21003' },
  ],
  departments: [
    { id: 2, number: '101' },
    { id: 4, number: '104' },
  ],
}

function setupProfileRequests() {
  const requests = {
    session: 0,
    profile: 0,
    options: 0,
    update: 0,
  }

  let currentProfile = { ...profile }

  server.use(
    http.get('*/api/v1/auth/session', () => {
      requests.session += 1
      return HttpResponse.json(authenticatedUser)
    }),

    http.get('*/api/v1/auth/profile', () => {
      requests.profile += 1
      return HttpResponse.json(currentProfile)
    }),

    http.get('*/api/v1/auth/profile-options', () => {
      requests.options += 1
      return HttpResponse.json(options)
    }),

    http.patch('*/api/v1/auth/profile', async ({ request }) => {
      requests.update += 1

      const changes = await request.json() as {
        building?: number
        department?: number
      }

      currentProfile = {
        ...currentProfile,
        ...changes,
        building_number:
          options.buildings.find(
            option => option.id === (
              changes.building ?? currentProfile.building
            ),
          )?.number ?? currentProfile.building_number,
        department_number:
          options.departments.find(
            option => option.id === (
              changes.department ?? currentProfile.department
            ),
          )?.number ?? currentProfile.department_number,
      }

      return HttpResponse.json(currentProfile)
    }),
  )

  return {
    requests,
    setProfile: (value: typeof profile) => {
      currentProfile = value
    },
  }
}

function NavigationHarness() {
  const [open, setOpen] = useState(true)

  return (
    <>
      <button onClick={() => setOpen(value => !value)}>
        Toggle profile
      </button>

      {open && <ProfilePage user={authenticatedUser} />}
    </>
  )
}

async function waitForProfile() {
  await screen.findByRole('button', {
    name: 'اطلاعات پروفایل',
  })
}

async function openDetails() {
  const user = userEvent.setup()

  await user.click(
    await screen.findByRole('button', {
      name: 'اطلاعات پروفایل',
    }),
  )

  return user
}

describe('Profile HTTP request efficiency', () => {
  it('loads the profile without fetching the session again', async () => {
    const { requests } = setupProfileRequests()

    renderWithQueryClient(
      <ProfilePage user={authenticatedUser} />,
    )

    await waitForProfile()

    expect(requests).toEqual({
      session: 0,
      profile: 1,
      options: 1,
      update: 0,
    })

    console.info(
      `OPTIMIZED_PROFILE_INITIAL=${JSON.stringify(requests)}`,
    )
  })

  it('shares profile options across five route openings', async () => {
    const { requests } = setupProfileRequests()
    const user = userEvent.setup()

    renderWithQueryClient(<NavigationHarness />)

    for (let index = 0; index < 5; index += 1) {
      await waitForProfile()

      await waitFor(() => {
        expect(requests.profile).toBe(index + 1)
      })

      expect(requests.options).toBe(1)
      expect(requests.session).toBe(0)

      if (index < 4) {
        const toggle = screen.getByRole('button', {
          name: 'Toggle profile',
        })

        await user.click(toggle)

        expect(
          screen.queryByRole('button', {
            name: 'اطلاعات پروفایل',
          }),
        ).not.toBeInTheDocument()

        await user.click(toggle)
      }
    }

    expect(requests).toEqual({
      session: 0,
      profile: 5,
      options: 1,
      update: 0,
    })

    console.info(
      `OPTIMIZED_PROFILE_FIVE_OPENS=${JSON.stringify(requests)}`,
    )
  })
})

describe('Profile draft and cache safety', () => {
  it('preserves an edited building during a profile refetch', async () => {
    const { setProfile } = setupProfileRequests()

    const { queryClient } = renderWithQueryClient(
      <ProfilePage user={authenticatedUser} />,
    )

    const user = await openDetails()

    await user.selectOptions(
      screen.getByRole('combobox', {
        name: 'شماره ساختمان',
      }),
      '3',
    )

    setProfile({
      ...profile,
      department: 4,
      department_number: '104',
    })

    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.profile.details,
        exact: true,
      })
    })

    expect(
      queryClient.getQueryData(queryKeys.profile.details),
    ).toMatchObject({
      building: 1,
      department: 4,
      department_number: '104',
    })

    console.info('PROFILE_REFETCH_CACHE_UPDATED=SUCCESS')

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', {
          name: 'شماره ساختمان',
        }),
      ).toHaveValue('3')

      expect(
        screen.getByRole('combobox', {
          name: 'شماره دپارتمان',
        }),
      ).toHaveValue('4')
    })

    expect(
      screen.getByRole('button', {
        name: 'ذخیره تغییرات',
      }),
    ).toBeEnabled()

    console.info('PROFILE_DRAFT_PRESERVED=SUCCESS')
  })

  it('updates the shared profile cache after saving', async () => {
    const { requests } = setupProfileRequests()

    const { queryClient } = renderWithQueryClient(
      <ProfilePage user={authenticatedUser} />,
    )

    const user = await openDetails()

    await user.selectOptions(
      screen.getByRole('combobox', {
        name: 'شماره ساختمان',
      }),
      '3',
    )

    await user.click(
      screen.getByRole('button', {
        name: 'ذخیره تغییرات',
      }),
    )

    expect(
      await screen.findByText(
        'اطلاعات پروفایل با موفقیت ذخیره شد.',
      ),
    ).toBeInTheDocument()

    expect(
      queryClient.getQueryData(queryKeys.profile.details),
    ).toMatchObject({
      building: 3,
      building_number: '21003',
    })

    expect(requests.update).toBe(1)

    expect(
      screen.getByRole('button', {
        name: 'ذخیره تغییرات',
      }),
    ).toBeDisabled()

    console.info('PROFILE_SHARED_CACHE_UPDATED=SUCCESS')
  })

  it('preserves the form when saving fails', async () => {
    setupProfileRequests()

    server.use(
      http.patch('*/api/v1/auth/profile', () =>
        HttpResponse.json(
          { detail: 'Unavailable' },
          { status: 503 },
        ),
      ),
    )

    const { queryClient } = renderWithQueryClient(
      <ProfilePage user={authenticatedUser} />,
    )

    const user = await openDetails()

    await user.selectOptions(
      screen.getByRole('combobox', {
        name: 'شماره ساختمان',
      }),
      '3',
    )

    await user.click(
      screen.getByRole('button', {
        name: 'ذخیره تغییرات',
      }),
    )

    expect(await screen.findByRole('alert')).toBeInTheDocument()

    expect(
      screen.getByRole('combobox', {
        name: 'شماره ساختمان',
      }),
    ).toHaveValue('3')

    expect(
      queryClient.getQueryData(queryKeys.profile.details),
    ).toMatchObject({
      building: 1,
    })

    console.info('PROFILE_FAILED_SAVE_PRESERVED=SUCCESS')
  })

  it('retries a failed query without reloading the application', async () => {
    const { requests } = setupProfileRequests()

    let failed = false

    server.use(
      http.get('*/api/v1/auth/profile', () => {
        requests.profile += 1

        if (!failed) {
          failed = true

          return HttpResponse.json(
            { detail: 'Unavailable' },
            { status: 503 },
          )
        }

        return HttpResponse.json(profile)
      }),
    )

    renderWithQueryClient(
      <ProfilePage user={authenticatedUser} />,
    )

    expect(await screen.findByRole('alert')).toBeInTheDocument()

    await userEvent.setup().click(
      screen.getByRole('button', {
        name: 'تلاش مجدد',
      }),
    )

    await waitForProfile()

    expect(requests.profile).toBe(2)
    expect(requests.options).toBe(1)
    expect(requests.session).toBe(0)

    console.info('PROFILE_QUERY_RETRY=SUCCESS')
  })
})


describe('Profile mutation session safety', () => {
  it('prevents duplicate profile submissions before React rerenders', async () => {
    const { requests } = setupProfileRequests()

    renderWithQueryClient(
      <ProfilePage user={authenticatedUser} />,
    )

    const user = await openDetails()

    await user.selectOptions(
      screen.getByRole('combobox', {
        name: 'شماره ساختمان',
      }),
      '3',
    )

    const form = screen.getByRole('button', {
      name: 'ذخیره تغییرات',
    }).closest('form')

    if (!form) throw new Error('Profile form not found')

    act(() => {
      fireEvent.submit(form)
      fireEvent.submit(form)
      fireEvent.submit(form)
    })

    expect(
      await screen.findByText(
        'اطلاعات پروفایل با موفقیت ذخیره شد.',
      ),
    ).toBeInTheDocument()

    expect(requests.update).toBe(1)

    console.info('PROFILE_DUPLICATE_SUBMISSION_BLOCKED=SUCCESS')
  })

  it('rejects a pending mutation response after the session closes', async () => {
    setupProfileRequests()

    let requests = 0

    let release!: () => void

    const pending = new Promise<void>(
      resolve => { release = resolve },
    )

    server.use(
      http.patch('*/api/v1/auth/profile', async () => {
        requests += 1

        await pending

        return HttpResponse.json({
          ...profile,
          building: 3,
          building_number: '21003',
        })
      }),
    )

    const {
      queryClient,
      mutationScope,
    } = renderWithQueryClient(
      <ProfilePage user={authenticatedUser} />,
    )

    try {
      const user = await openDetails()

      await user.selectOptions(
        screen.getByRole('combobox', {
          name: 'شماره ساختمان',
        }),
        '3',
      )

      await user.click(
        screen.getByRole('button', {
          name: 'ذخیره تغییرات',
        }),
      )

      await waitFor(() => {
        expect(requests).toBe(1)
      })

      await act(async () => {
        mutationScope.close()
        release()
      })

      await waitFor(() => {
        expect(queryClient.isMutating()).toBe(0)
      })

      expect(
        queryClient.getQueryData(
          queryKeys.profile.details,
        ),
      ).toMatchObject({
        building: 1,
      })

      expect(
        screen.queryByText(
          'اطلاعات پروفایل با موفقیت ذخیره شد.',
        ),
      ).not.toBeInTheDocument()

      console.info('PROFILE_LATE_MUTATION_REJECTED=SUCCESS')
    } finally {
      release()
    }
  })

  it('blocks new profile submissions after the session closes', async () => {
    const { requests } = setupProfileRequests()

    const { mutationScope } = renderWithQueryClient(
      <ProfilePage user={authenticatedUser} />,
    )

    const user = await openDetails()

    await user.selectOptions(
      screen.getByRole('combobox', {
        name: 'شماره ساختمان',
      }),
      '3',
    )

    mutationScope.close()

    await user.click(
      screen.getByRole('button', {
        name: 'ذخیره تغییرات',
      }),
    )

    expect(requests.update).toBe(0)

    console.info('PROFILE_CLOSED_SESSION_BLOCKED=SUCCESS')
  })
})

describe('Profile final draft safety', () => {
  it('discards a reverted draft and follows later backend changes', async () => {
    const { requests, setProfile } =
      setupProfileRequests()

    const { queryClient } =
      renderWithQueryClient(
        <ProfilePage user={authenticatedUser} />,
      )

    const user = await openDetails()

    const building = screen.getByRole('combobox', {
      name: 'شماره ساختمان',
    })

    const save = screen.getByRole('button', {
      name: 'ذخیره تغییرات',
    })

    await user.selectOptions(building, '3')

    expect(save).toBeEnabled()

    await user.selectOptions(building, '1')

    expect(save).toBeDisabled()

    setProfile({
      ...profile,
      building: 3,
      building_number: '21003',
    })

    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.profile.details,
        exact: true,
      })
    })

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', {
          name: 'شماره ساختمان',
        }),
      ).toHaveValue('3')

      expect(
        screen.getByRole('button', {
          name: 'ذخیره تغییرات',
        }),
      ).toBeDisabled()
    })

    expect(requests.update).toBe(0)
    expect(requests.profile).toBe(2)

    console.info('PROFILE_REVERTED_DRAFT_CLEARED=SUCCESS')
  })
})
