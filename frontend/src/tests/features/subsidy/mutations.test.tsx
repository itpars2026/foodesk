import { useState } from 'react'

import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react'

import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'

import {
  renderWithQueryClient,
} from '@tests/support/queryClient'

import { server } from '@tests/support/server'

import SubsidyPreferencesPanel
  from '@/features/subsidy/components/SubsidyPreferencesPanel'

const endpoint = '*/api/v1/auth/subsidy-preferences'

const firstMonth = {
  jalali_year: 1405,
  jalali_month: 9,
  receive_subsidy: true,
  can_change: true,
  deadline: '2026-12-11T06:30:00Z',
}

const secondMonth = {
  ...firstMonth,
  jalali_month: 10,
  deadline: '2027-01-10T06:30:00Z',
}

function setupRequests() {
  const requests = {
    get: 0,
    patch: 0,
  }

  const bodies: unknown[] = []

  server.use(
    http.get(endpoint, () => {
      requests.get += 1

      return HttpResponse.json({
        months: [firstMonth, secondMonth],
      })
    }),

    http.patch(endpoint, async ({ request }) => {
      requests.patch += 1

      const data = await request.json() as {
        jalali_year: number
        jalali_month: number
        receive_subsidy: boolean
      }

      bodies.push(data)

      return HttpResponse.json({
        ...(data.jalali_month === 9
          ? firstMonth
          : secondMonth),
        receive_subsidy: data.receive_subsidy,
      })
    }),
  )

  return { requests, bodies }
}

async function openDialog(index = 0) {
  const user = userEvent.setup()

  const checkboxes =
    await screen.findAllByRole('checkbox')

  await user.click(checkboxes[index])

  await user.click(
    screen.getAllByRole('button', {
      name: 'ذخیره تغییرات',
    })[index],
  )

  return screen.getByRole('dialog', {
    name: 'تأیید تغییر وضعیت یارانه',
  })
}

function confirm(dialog: HTMLElement) {
  fireEvent.click(
    within(dialog).getByRole('button', {
      name: 'تأیید و ذخیره',
    }),
  )
}

async function expectSaved() {
  expect(
    await screen.findByText(
      'انتخاب این ماه ذخیره شد.',
    ),
  ).toBeInTheDocument()
}

describe('Subsidy mutation cache safety', () => {
  it('blocks duplicate PATCH requests and preserves the exact payload', async () => {
    const { requests, bodies } = setupRequests()

    renderWithQueryClient(
      <SubsidyPreferencesPanel />,
    )

    const dialog = await openDialog()

    act(() => {
      const button = within(dialog).getByRole(
        'button',
        { name: 'تأیید و ذخیره' },
      )

      fireEvent.click(button)
      fireEvent.click(button)
      fireEvent.click(button)
    })

    await expectSaved()

    expect(requests.patch).toBe(1)

    expect(bodies).toEqual([
      {
        jalali_year: 1405,
        jalali_month: 9,
        receive_subsidy: false,
      },
    ])

    console.info('SUBSIDY_DUPLICATE_BLOCKED=SUCCESS')
    console.info('SUBSIDY_PATCH_CONTRACT=SUCCESS')
  })

  it('updates only the selected month and invalidates history subsidies', async () => {
    const { requests } = setupRequests()

    const { queryClient } = renderWithQueryClient(
      <SubsidyPreferencesPanel />,
    )

    const unrelated = [
      queryKeys.reservations.history,
      queryKeys.reservations.wallet,
      queryKeys.profile.details,
      queryKeys.catalog.foods,
    ]

    const keys = [
      ...unrelated,
      queryKeys.reservations.historySubsidies,
    ]

    for (const key of keys) {
      queryClient.setQueryDefaults(
        key,
        { gcTime: 300000 },
      )

      queryClient.setQueryData(key, [])
    }

    const dialog = await openDialog(1)

    confirm(dialog)

    await expectSaved()

    expect(
      queryClient.getQueryData(
        queryKeys.profile.subsidyPreferences,
      ),
    ).toEqual({
      months: [
        firstMonth,
        {
          ...secondMonth,
          receive_subsidy: false,
        },
      ],
    })

    expect(
      queryClient.getQueryState(
        queryKeys.reservations.historySubsidies,
      )?.isInvalidated,
    ).toBe(true)

    for (const key of unrelated) {
      expect(
        queryClient.getQueryState(key)?.isInvalidated,
      ).toBe(false)
    }

    expect(requests.get).toBe(1)
    expect(requests.patch).toBe(1)

    console.info('SUBSIDY_MONTH_ISOLATION=SUCCESS')
    console.info('SUBSIDY_HISTORY_INVALIDATION=SUCCESS')
  })

  it('preserves preferences when the PATCH request fails', async () => {
    setupRequests()

    server.use(
      http.patch(endpoint, () =>
        HttpResponse.json(
          { detail: 'خطای آزمایشی' },
          { status: 400 },
        ),
      ),
    )

    const { queryClient } = renderWithQueryClient(
      <SubsidyPreferencesPanel />,
    )

    const dialog = await openDialog()

    confirm(dialog)

    expect(
      await within(dialog).findByRole('alert'),
    ).toBeInTheDocument()

    expect(dialog).toHaveAttribute('open')

    expect(
      queryClient.getQueryData(
        queryKeys.profile.subsidyPreferences,
      ),
    ).toEqual({
      months: [firstMonth, secondMonth],
    })

    console.info('SUBSIDY_FAILED_WRITE_PRESERVED=SUCCESS')
  })
})

describe('Subsidy mutation session safety', () => {
  it('does not publish a pending mutation after session closure', async () => {
    const { requests } = setupRequests()

    let release!: () => void

    const pending = new Promise<void>(
      resolve => { release = resolve },
    )

    server.use(
      http.patch(endpoint, async () => {
        requests.patch += 1

        await pending

        return HttpResponse.json({
          ...firstMonth,
          receive_subsidy: false,
        })
      }),
    )

    const {
      mutationScope,
      queryClient,
    } = renderWithQueryClient(
      <SubsidyPreferencesPanel />,
    )

    try {
      const dialog = await openDialog()

      confirm(dialog)

      await waitFor(() => {
        expect(requests.patch).toBe(1)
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
          queryKeys.profile.subsidyPreferences,
        ),
      ).toEqual({
        months: [firstMonth, secondMonth],
      })

      expect(
        screen.queryByText(
          'انتخاب این ماه ذخیره شد.',
        ),
      ).not.toBeInTheDocument()

      console.info('SUBSIDY_LATE_RESPONSE_REJECTED=SUCCESS')
    } finally {
      release()
    }
  })

  it('blocks new writes in a closed session', async () => {
    const { requests } = setupRequests()

    const { mutationScope } =
      renderWithQueryClient(
        <SubsidyPreferencesPanel />,
      )

    const dialog = await openDialog()

    mutationScope.close()

    confirm(dialog)

    expect(requests.patch).toBe(0)

    console.info('SUBSIDY_CLOSED_SESSION_BLOCKED=SUCCESS')
  })

  it('hides cached data and blocks requests when disabled', async () => {
    const { requests } = setupRequests()

    function FeatureHarness() {
      const [enabled, setEnabled] = useState(false)

      return (
        <>
          <button onClick={() => setEnabled(false)}>
            Disable subsidy
          </button>

          <SubsidyPreferencesPanel enabled={enabled} />
        </>
      )
    }

    const { queryClient } =
      renderWithQueryClient(<FeatureHarness />)

    queryClient.setQueryData(
      queryKeys.profile.subsidyPreferences,
      {
        months: [firstMonth, secondMonth],
      },
    )

    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey:
          queryKeys.profile.subsidyPreferences,
        exact: true,
      })
    })

    expect(
      screen.queryByRole('checkbox'),
    ).not.toBeInTheDocument()

    expect(
      screen.queryByRole('dialog'),
    ).not.toBeInTheDocument()

    expect(requests.get).toBe(0)
    expect(requests.patch).toBe(0)

    console.info('SUBSIDY_DISABLED_CACHE_HIDDEN=SUCCESS')
  })
})

describe('Subsidy final lifecycle safety', () => {
  function FeatureToggleHarness() {
    const [enabled, setEnabled] = useState(true)

    return (
      <>
        <button onClick={() => setEnabled(value => !value)}>
          Toggle subsidy
        </button>

        <SubsidyPreferencesPanel enabled={enabled} />
      </>
    )
  }

  it('discards the pending confirmation when the feature is disabled and reopened', async () => {
    const { requests } = setupRequests()

    const user = userEvent.setup()

    renderWithQueryClient(
      <FeatureToggleHarness />,
    )

    const dialog = await openDialog()

    expect(dialog).toHaveAttribute('open')

    const toggle = screen.getByRole('button', {
      name: 'Toggle subsidy',
    })

    await user.click(toggle)

    expect(
      screen.queryByRole('dialog'),
    ).not.toBeInTheDocument()

    expect(
      screen.queryByRole('checkbox'),
    ).not.toBeInTheDocument()

    expect(requests.patch).toBe(0)

    await user.click(toggle)

    await waitFor(() => {
      expect(requests.get).toBe(2)
    })

    await waitFor(() => {
      const checkboxes =
        screen.getAllByRole('checkbox')

      expect(checkboxes[0]).toBeChecked()
      expect(checkboxes[1]).toBeChecked()
    })

    expect(
      screen.queryByRole('dialog'),
    ).not.toBeInTheDocument()

    expect(requests.patch).toBe(0)

    console.info(
      'SUBSIDY_FEATURE_TOGGLE_DRAFT_RESET=SUCCESS',
    )
  })

  it('does not reopen a confirmation after disabling the feature during a pending write', async () => {
    const { requests } = setupRequests()

    const user = userEvent.setup()

    let release!: () => void

    const pending = new Promise<void>(
      resolve => { release = resolve },
    )

    server.use(
      http.patch(endpoint, async () => {
        requests.patch += 1

        await pending

        return HttpResponse.json({
          ...firstMonth,
          receive_subsidy: false,
        })
      }),
    )

    const { queryClient, mutationScope } =
      renderWithQueryClient(
        <FeatureToggleHarness />,
      )

    try {
      const dialog = await openDialog()

      confirm(dialog)

      await waitFor(() => {
        expect(requests.patch).toBe(1)
      })

      await user.click(
        screen.getByRole('button', {
          name: 'Toggle subsidy',
        }),
      )

      expect(
        screen.queryByRole('checkbox'),
      ).not.toBeInTheDocument()

      expect(mutationScope.isActive()).toBe(true)

      await act(async () => {
        release()
      })

      await waitFor(() => {
        expect(queryClient.isMutating()).toBe(0)
      })

      expect(
        screen.queryByRole('dialog'),
      ).not.toBeInTheDocument()

      expect(
        screen.queryByText('انتخاب این ماه ذخیره شد.'),
      ).not.toBeInTheDocument()

      expect(requests.patch).toBe(1)

      console.info(
        'SUBSIDY_DISABLED_PENDING_WRITE_UI_SAFE=SUCCESS',
      )
    } finally {
      release()
    }
  })

  it('blocks confirmation when refreshed backend eligibility locks the month', async () => {
    const { requests } = setupRequests()

    const { queryClient } =
      renderWithQueryClient(
        <SubsidyPreferencesPanel />,
      )

    await openDialog()

    server.use(
      http.get(endpoint, () => {
        requests.get += 1

        return HttpResponse.json({
          months: [
            {
              ...firstMonth,
              can_change: false,
            },
            secondMonth,
          ],
        })
      }),
    )

    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey:
          queryKeys.profile.subsidyPreferences,
        exact: true,
      })
    })

    await waitFor(() => {
      expect(
        queryClient.getQueryData(
          queryKeys.profile.subsidyPreferences,
        ),
      ).toEqual({
        months: [
          {
            ...firstMonth,
            can_change: false,
          },
          secondMonth,
        ],
      })
    })

    const dialog = screen.queryByRole('dialog')

    expect(dialog).not.toBeNull()
    if (!dialog) {
      throw new Error("Confirmation dialog missing")
    }
    confirm(dialog)

    expect(requests.patch).toBe(0)
    expect(requests.get).toBe(2)

    console.info(
      'SUBSIDY_LOCKED_MONTH_CONFIRMATION_BLOCKED=SUCCESS',
    )
  })

  it('blocks confirmation for a month removed from the backend response', async () => {
    const { requests } = setupRequests()

    const { queryClient } =
      renderWithQueryClient(
        <SubsidyPreferencesPanel />,
      )

    await openDialog()

    server.use(
      http.get(endpoint, () => {
        requests.get += 1

        return HttpResponse.json({
          months: [secondMonth],
        })
      }),
    )

    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey:
          queryKeys.profile.subsidyPreferences,
        exact: true,
      })
    })

    await waitFor(() => {
      expect(
        queryClient.getQueryData(
          queryKeys.profile.subsidyPreferences,
        ),
      ).toEqual({
        months: [secondMonth],
      })
    })

    const dialog = screen.queryByRole('dialog')

    expect(dialog).not.toBeNull()
    if (!dialog) {
      throw new Error("Confirmation dialog missing")
    }
    confirm(dialog)

    expect(requests.patch).toBe(0)
    expect(requests.get).toBe(2)

    console.info(
      'SUBSIDY_REMOVED_MONTH_CONFIRMATION_BLOCKED=SUCCESS',
    )
  })
})

describe('Subsidy shared-session performance', () => {
  it('fetches fresh preferences across five openings in one session', async () => {
    const { requests } = setupRequests()
    const user = userEvent.setup()

    function NavigationHarness() {
      const [visible, setVisible] = useState(true)

      return (
        <>
          <button onClick={() => setVisible(value => !value)}>
            Toggle panel
          </button>

          {visible && <SubsidyPreferencesPanel />}
        </>
      )
    }

    const { queryClient, mutationScope } =
      renderWithQueryClient(<NavigationHarness />)

    const toggle = screen.getByRole('button', {
      name: 'Toggle panel',
    })

    for (let index = 0; index < 5; index += 1) {
      await waitFor(() => {
        expect(requests.get).toBe(index + 1)

        expect(
          queryClient.getQueryState(
            queryKeys.profile.subsidyPreferences,
          )?.fetchStatus,
        ).toBe('idle')

        expect(
          screen.getAllByRole('checkbox'),
        ).toHaveLength(2)
      })

      expect(mutationScope.isActive()).toBe(true)

      if (index < 4) {
        await user.click(toggle)

        expect(
          screen.queryByRole('checkbox'),
        ).not.toBeInTheDocument()

        await user.click(toggle)
      }
    }

    expect(requests).toEqual({
      get: 5,
      patch: 0,
    })

    console.info(
      'OPTIMIZED_SUBSIDY_FIVE_OPENS={"preferences":5,"update":0}',
    )

    console.info(
      'SUBSIDY_SHARED_SESSION_FRESHNESS=SUCCESS',
    )
  })
})

describe('Subsidy backend deadline authority', () => {
  it('does not publish a successful change when the deadline expires before confirmation', async () => {
    const { requests } = setupRequests()

    const message = 'مهلت تغییر وضعیت یارانه به پایان رسیده است.'

    server.use(
      http.patch(endpoint, () => {
        requests.patch += 1

        return HttpResponse.json(
          { detail: message },
          { status: 400 },
        )
      }),
    )

    const { queryClient } =
      renderWithQueryClient(
        <SubsidyPreferencesPanel />,
      )

    const dialog = await openDialog()

    confirm(dialog)

    expect(
      await screen.findByText(message),
    ).toBeInTheDocument()

    await waitFor(() => {
      expect(queryClient.isMutating()).toBe(0)
    })

    expect(requests.patch).toBe(1)

    expect(
      queryClient.getQueryData(
        queryKeys.profile.subsidyPreferences,
      ),
    ).toEqual({
      months: [firstMonth, secondMonth],
    })

    expect(
      screen.queryByText('انتخاب این ماه ذخیره شد.'),
    ).not.toBeInTheDocument()

    console.info(
      'SUBSIDY_BACKEND_DEADLINE_REJECTION=SUCCESS',
    )
  })
})


describe('Subsidy financial confirmation safety', () => {
  it('avoids a redundant PATCH when the backend already has the selected preference', async () => {
    const { requests } = setupRequests()

    const { queryClient } = renderWithQueryClient(
      <SubsidyPreferencesPanel />,
    )

    await openDialog()

    const updatedMonth = {
      ...firstMonth,
      receive_subsidy: false,
    }

    server.use(
      http.get(endpoint, () => {
        requests.get += 1

        return HttpResponse.json({
          months: [
            updatedMonth,
            secondMonth,
          ],
        })
      }),
    )

    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey:
          queryKeys.profile.subsidyPreferences,
        exact: true,
      })
    })

    await waitFor(() => {
      expect(
        queryClient.getQueryData(
          queryKeys.profile.subsidyPreferences,
        ),
      ).toEqual({
        months: [
          updatedMonth,
          secondMonth,
        ],
      })
    })

    const dialog = screen.getByRole('dialog')

    expect(
      within(dialog).getByRole('button', {
        name: 'تأیید و ذخیره',
      }),
    ).toBeEnabled()

    confirm(dialog)

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog'),
      ).not.toBeInTheDocument()
    })

    expect(requests.get).toBe(2)
    expect(requests.patch).toBe(0)

    console.info(
      'SUBSIDY_REDUNDANT_PATCH_BLOCKED=SUCCESS',
    )
  })

  it('preserves independent monthly drafts when saving one month', async () => {
    const { requests, bodies } = setupRequests()

    const user = userEvent.setup()

    const { queryClient } = renderWithQueryClient(
      <SubsidyPreferencesPanel />,
    )

    const checkboxes =
      await screen.findAllByRole('checkbox')

    expect(checkboxes).toHaveLength(2)

    await user.click(checkboxes[0])
    await user.click(checkboxes[1])

    expect(checkboxes[0]).not.toBeChecked()
    expect(checkboxes[1]).not.toBeChecked()

    await user.click(
      screen.getAllByRole('button', {
        name: 'ذخیره تغییرات',
      })[0],
    )

    confirm(screen.getByRole('dialog'))

    await expectSaved()

    await waitFor(() => {
      expect(requests.patch).toBe(1)

      const buttons = screen.getAllByRole(
        'button',
        { name: 'ذخیره تغییرات' },
      )

      expect(buttons[0]).toBeDisabled()
      expect(buttons[1]).toBeEnabled()
    })

    expect(
      screen.getAllByRole('checkbox')[1],
    ).not.toBeChecked()

    expect(
      queryClient.getQueryData(
        queryKeys.profile.subsidyPreferences,
      ),
    ).toEqual({
      months: [
        {
          ...firstMonth,
          receive_subsidy: false,
        },
        secondMonth,
      ],
    })

    await user.click(
      screen.getAllByRole('button', {
        name: 'ذخیره تغییرات',
      })[1],
    )

    confirm(screen.getByRole('dialog'))

    await waitFor(() => {
      expect(
        queryClient.getQueryData(
          queryKeys.profile.subsidyPreferences,
        ),
      ).toEqual({
        months: [
          {
            ...firstMonth,
            receive_subsidy: false,
          },
          {
            ...secondMonth,
            receive_subsidy: false,
          },
        ],
      })
    })

    expect(requests.get).toBe(1)
    expect(requests.patch).toBe(2)

    expect(bodies).toEqual([
      {
        jalali_year: 1405,
        jalali_month: 9,
        receive_subsidy: false,
      },
      {
        jalali_year: 1405,
        jalali_month: 10,
        receive_subsidy: false,
      },
    ])

    console.info(
      'SUBSIDY_FINANCIAL_DRAFT_ISOLATION=SUCCESS',
    )
  })

  it('disables confirmation while eligibility is being refreshed', async () => {
    const { requests } = setupRequests()

    const { queryClient } = renderWithQueryClient(
      <SubsidyPreferencesPanel />,
    )

    await openDialog()

    let release!: () => void

    const pending = new Promise<void>(
      resolve => {
        release = resolve
      },
    )

    server.use(
      http.get(endpoint, async () => {
        requests.get += 1

        await pending

        return HttpResponse.json({
          months: [
            firstMonth,
            secondMonth,
          ],
        })
      }),
    )

    let refresh!: Promise<void>

    try {
      act(() => {
        refresh = queryClient.invalidateQueries({
          queryKey:
            queryKeys.profile.subsidyPreferences,
          exact: true,
        })
      })

      await waitFor(() => {
        expect(requests.get).toBe(2)

        expect(
          within(screen.getByRole('dialog'))
            .getByRole('button', {
              name: 'تأیید و ذخیره',
            }),
        ).toBeDisabled()
      })

      confirm(screen.getByRole('dialog'))

      expect(requests.patch).toBe(0)

      await act(async () => {
        release()
        await refresh
      })

      await waitFor(() => {
        expect(
          within(screen.getByRole('dialog'))
            .getByRole('button', {
              name: 'تأیید و ذخیره',
            }),
        ).toBeEnabled()
      })

      expect(requests.patch).toBe(0)

      console.info(
        'SUBSIDY_PENDING_REFRESH_BLOCKED=SUCCESS',
      )
    } finally {
      release()
      await refresh
    }
  })

  it('blocks confirmation after a failed eligibility refresh', async () => {
    const { requests } = setupRequests()

    const { queryClient } = renderWithQueryClient(
      <SubsidyPreferencesPanel />,
    )

    await openDialog()

    server.use(
      http.get(endpoint, () => {
        requests.get += 1

        return HttpResponse.json(
          { detail: 'خطای دریافت تنظیمات یارانه' },
          { status: 503 },
        )
      }),
    )

    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey:
          queryKeys.profile.subsidyPreferences,
        exact: true,
      })
    })

    expect(
      await screen.findByRole('alert'),
    ).not.toBeEmptyDOMElement()

    expect(
      screen.queryByRole('dialog'),
    ).not.toBeInTheDocument()

    expect(
      screen.queryByRole('button', {
        name: 'تأیید و ذخیره',
      }),
    ).not.toBeInTheDocument()

    expect(
      screen.getByRole('button', {
        name: 'تلاش مجدد',
      }),
    ).toBeEnabled()

    expect(requests.get).toBe(2)
    expect(requests.patch).toBe(0)

    console.info(
      'SUBSIDY_FAILED_REFRESH_BLOCKED=SUCCESS',
    )
  })

  it('dismisses confirmation without submitting a PATCH', async () => {
    const { requests } = setupRequests()

    const user = userEvent.setup()

    renderWithQueryClient(
      <SubsidyPreferencesPanel />,
    )

    const dialog = await openDialog()

    await user.click(
      within(dialog).getByRole('button', {
        name: 'انصراف',
      }),
    )

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog'),
      ).not.toBeInTheDocument()
    })

    expect(requests.get).toBe(1)
    expect(requests.patch).toBe(0)

    expect(
      screen.getAllByRole('checkbox')[0],
    ).not.toBeChecked()

    expect(
      screen.getAllByRole('button', {
        name: 'ذخیره تغییرات',
      })[0],
    ).toBeEnabled()

    console.info(
      'SUBSIDY_DISMISS_WITHOUT_WRITE=SUCCESS',
    )
  })

  it('allows retry after a failed financial mutation', async () => {
    const { requests, bodies } = setupRequests()

    server.use(
      http.patch(endpoint, async ({ request }) => {
        requests.patch += 1

        const body = await request.json()

        bodies.push(body)

        if (requests.patch === 1) {
          return HttpResponse.json(
            { detail: 'خطای آزمایشی ثبت یارانه' },
            { status: 400 },
          )
        }

        return HttpResponse.json({
          ...firstMonth,
          receive_subsidy: false,
        })
      }),
    )

    const { queryClient } = renderWithQueryClient(
      <SubsidyPreferencesPanel />,
    )

    const dialog = await openDialog()

    confirm(dialog)

    expect(
      await within(dialog).findByRole('alert'),
    ).not.toBeEmptyDOMElement()

    await waitFor(() => {
      expect(
        within(dialog).getByRole('button', {
          name: 'تأیید و ذخیره',
        }),
      ).toBeEnabled()
    })

    expect(
      queryClient.getQueryData(
        queryKeys.profile.subsidyPreferences,
      ),
    ).toEqual({
      months: [
        firstMonth,
        secondMonth,
      ],
    })

    expect(requests.patch).toBe(1)

    confirm(dialog)

    await expectSaved()

    expect(requests.get).toBe(1)
    expect(requests.patch).toBe(2)

    const expectedPayload = {
      jalali_year: 1405,
      jalali_month: 9,
      receive_subsidy: false,
    }

    expect(bodies).toEqual([
      expectedPayload,
      expectedPayload,
    ])

    expect(
      queryClient.getQueryData(
        queryKeys.profile.subsidyPreferences,
      ),
    ).toEqual({
      months: [
        {
          ...firstMonth,
          receive_subsidy: false,
        },
        secondMonth,
      ],
    })

    console.info(
      'SUBSIDY_FINANCIAL_RETRY_RECOVERY=SUCCESS',
    )
  })
})
