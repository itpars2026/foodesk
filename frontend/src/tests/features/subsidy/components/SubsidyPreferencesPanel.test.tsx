import { renderWithQueryClient } from '@tests/support/queryClient'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'

import { server } from '@tests/support/server'
import type { SubsidyPreferenceMonth } from '@/api/types'
import SubsidyPreferencesPanel from '@/features/subsidy/components/SubsidyPreferencesPanel'

const endpoint = '*/api/v1/auth/subsidy-preferences'

const firstMonth: SubsidyPreferenceMonth = {
  jalali_year: 1405,
  jalali_month: 9,
  receive_subsidy: true,
  can_change: true,
  deadline: '2026-12-11T06:30:00Z',
}

const secondMonth: SubsidyPreferenceMonth = {
  jalali_year: 1405,
  jalali_month: 10,
  receive_subsidy: true,
  can_change: true,
  deadline: '2027-01-10T06:30:00Z',
}

function mockPreferences(
  patch: (request: Request) => Response | Promise<Response> = async (request) => {
    const data = await request.json() as { receive_subsidy: boolean }
    return HttpResponse.json({
      ...firstMonth,
      receive_subsidy: data.receive_subsidy,
    })
  },
) {
  let patchCount = 0

  server.use(
    http.get(endpoint, () =>
      HttpResponse.json({ months: [firstMonth, secondMonth] }),
    ),
    http.patch(endpoint, async ({ request }) => {
      patchCount += 1
      return patch(request)
    }),
  )

  return () => patchCount
}

async function openConfirmation() {
  const user = userEvent.setup()
  renderWithQueryClient(<SubsidyPreferencesPanel />)

  const checkboxes = await screen.findAllByRole('checkbox')
  await user.click(checkboxes[0])

  await user.click(
    screen.getAllByRole('button', { name: 'ذخیره تغییرات' })[0],
  )

  const dialog = screen.getByRole('dialog', {
    name: 'تأیید تغییر وضعیت یارانه',
  })

  return { user, dialog }
}

describe('SubsidyPreferencesPanel confirmation', () => {
  it('shows old and new states without saving immediately', async () => {
    const patchCount = mockPreferences()
    const { dialog } = await openConfirmation()

    expect(within(dialog).getByText(/آذر\s+۱۴۰۵/)).toBeInTheDocument()
    expect(within(dialog).getByText('دریافت یارانه')).toBeInTheDocument()
    expect(within(dialog).getByText('پرداخت آزاد')).toBeInTheDocument()
    expect(patchCount()).toBe(0)
  })

  it('cancels without sending a PATCH request', async () => {
    const patchCount = mockPreferences()
    const { user, dialog } = await openConfirmation()

    await user.click(within(dialog).getByRole('button', { name: 'انصراف' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(patchCount()).toBe(0)
  })

  it('handles the native dialog close event without saving', async () => {
    const patchCount = mockPreferences()
    const { dialog } = await openConfirmation()

    fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }))
    ;(dialog as HTMLDialogElement).close()
    fireEvent(dialog, new Event('close', { bubbles: false }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(patchCount()).toBe(0)
  })

  it('saves only after the user confirms', async () => {
    const patchCount = mockPreferences()
    const { user, dialog } = await openConfirmation()

    expect(patchCount()).toBe(0)

    await user.click(
      within(dialog).getByRole('button', { name: 'تأیید و ذخیره' }),
    )

    await waitFor(() => {
      expect(patchCount()).toBe(1)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    expect(
      screen.getByText('انتخاب این ماه ذخیره شد.'),
    ).toBeInTheDocument()
  })

  it('keeps the dialog open after an API error and allows retry', async () => {
    const patchCount = mockPreferences(() =>
      HttpResponse.json(
        { detail: 'خطای آزمایشی ذخیره' },
        { status: 400 },
      ),
    )

    const { user, dialog } = await openConfirmation()

    await user.click(
      within(dialog).getByRole('button', { name: 'تأیید و ذخیره' }),
    )

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(patchCount()).toBe(1)
    expect(dialog).toHaveAttribute('open')

    server.use(
      http.patch(endpoint, async ({ request }) => {
        const data = await request.json() as { receive_subsidy: boolean }
        return HttpResponse.json({
          ...firstMonth,
          receive_subsidy: data.receive_subsidy,
        })
      }),
    )

    await user.click(
      within(dialog).getByRole('button', { name: 'تأیید و ذخیره' }),
    )

    expect(
      await screen.findByText('انتخاب این ماه ذخیره شد.'),
    ).toBeInTheDocument()
  })

  it('disables repeated confirmations while saving', async () => {
    let finish!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => {
      finish = resolve
    })

    const patchCount = mockPreferences(() => pending)
    const { user, dialog } = await openConfirmation()

    await user.click(
      within(dialog).getByRole('button', { name: 'تأیید و ذخیره' }),
    )

    const savingButton = within(dialog).getByRole('button', {
      name: 'در حال ذخیره…',
    })

    expect(savingButton).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'انصراف' })).toBeDisabled()
    expect(patchCount()).toBe(1)

    finish(HttpResponse.json({
      ...firstMonth,
      receive_subsidy: false,
    }))

    expect(
      await screen.findByText('انتخاب این ماه ذخیره شد.'),
    ).toBeInTheDocument()
    expect(patchCount()).toBe(1)
  })
})
