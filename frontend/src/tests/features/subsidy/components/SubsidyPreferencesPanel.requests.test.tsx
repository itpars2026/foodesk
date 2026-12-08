import { renderWithQueryClient } from '@tests/support/queryClient'
import {
  screen,
  waitFor,
  within,
} from '@testing-library/react'

import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { server } from '@tests/support/server'
import SubsidyPreferencesPanel from '@/features/subsidy/components/SubsidyPreferencesPanel'

const endpoint = '*/api/v1/auth/subsidy-preferences'

function setupSubsidyRequests() {
  const requests = {
    preferences: 0,
    update: 0,
  }

  const firstMonth = {
    jalali_year: 1405,
    jalali_month: 9,
    receive_subsidy: true,
    can_change: true,
    deadline: '2026-12-11T06:30:00Z',
  }

  const secondMonth = {
    jalali_year: 1405,
    jalali_month: 10,
    receive_subsidy: true,
    can_change: true,
    deadline: '2027-01-10T06:30:00Z',
  }

  server.use(
    http.get(endpoint, () => {
      requests.preferences += 1

      return HttpResponse.json({
        months: [firstMonth, secondMonth],
      })
    }),

    http.patch(endpoint, async ({ request }) => {
      requests.update += 1

      const data = await request.json() as {
        receive_subsidy: boolean
      }

      return HttpResponse.json({
        ...firstMonth,
        receive_subsidy: data.receive_subsidy,
      })
    }),
  )

  return requests
}

describe('Subsidy HTTP request baseline', () => {
  it('measures five separate subsidy panel openings', async () => {
    const requests = setupSubsidyRequests()

    for (let index = 0; index < 5; index += 1) {
      const view = renderWithQueryClient(
        <SubsidyPreferencesPanel />,
      )

      await screen.findAllByRole('checkbox')

      expect(requests.preferences).toBe(index + 1)

      view.unmount()
    }

    expect(requests.update).toBe(0)

    console.info(
      `BASELINE_SUBSIDY_FIVE_OPENS=${JSON.stringify(requests)}`,
    )
  })

  it('measures requests after a confirmed subsidy change', async () => {
    const requests = setupSubsidyRequests()
    const user = userEvent.setup()

    renderWithQueryClient(<SubsidyPreferencesPanel />)

    const checkboxes =
      await screen.findAllByRole('checkbox')

    await user.click(checkboxes[0])

    await user.click(
      screen.getAllByRole('button', {
        name: 'ذخیره تغییرات',
      })[0],
    )

    const dialog = screen.getByRole('dialog', {
      name: 'تأیید تغییر وضعیت یارانه',
    })

    const confirmButton = within(dialog).getByRole(
      'button',
      { name: /تأیید/ },
    )

    await user.click(confirmButton)

    await waitFor(() => {
      expect(requests.update).toBe(1)
      expect(
        screen.queryByRole('dialog'),
      ).not.toBeInTheDocument()
    })

    expect(requests.preferences).toBe(1)

    console.info(
      `BASELINE_SUBSIDY_UPDATE=${JSON.stringify(requests)}`,
    )
  })
})
