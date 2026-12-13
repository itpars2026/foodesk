import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderWithQueryClient } from '@tests/support/queryClient'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'

import { server } from '@tests/support/server'
import { formatDate } from '@/utils/date'
import ReportPage from '@/pages/ReportPage'

const buildingsResponse = {
  buildings: [
    {
      building_number: '01',
      reserved_count: 3,
      days: [
        {
          date: '2026-12-01',
          food: 'قورمه سبزی',
          reserved_count: 2,
          food_quantity: 4,
        },
        {
          date: '2026-12-02',
          food: 'زرشک پلو',
          reserved_count: 1,
          food_quantity: 1,
        },
      ],
    },
    {
      building_number: '02',
      reserved_count: 1,
      days: [
        {
          date: '2026-12-01',
          food: 'عدس پلو',
          reserved_count: 1,
          food_quantity: 2,
        },
      ],
    },
  ],
}

function mockBuildings(
  response: typeof buildingsResponse = buildingsResponse,
) {
  server.use(
    http.get('*/api/v1/reports/daily/buildings', () =>
      HttpResponse.json(response),
    ),
  )
}

describe('Building-based daily report', () => {
  it('shows collapsed building accordions and total active reservations', async () => {
    mockBuildings()
    renderWithQueryClient(<ReportPage />)

    const first = await screen.findByRole('button', { name: /ساختمان 01/ })
    const second = screen.getByRole('button', { name: /ساختمان 02/ })

    expect(first).toHaveAttribute('aria-expanded', 'false')
    expect(second).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('مجموع رزروها:').parentElement)
      .toHaveTextContent('۴')
    expect(screen.queryByText('قورمه سبزی')).not.toBeInTheDocument()
  })

  it('opens a building and its days to show reservation and food quantities', async () => {
    const user = userEvent.setup()
    mockBuildings()
    renderWithQueryClient(<ReportPage />)

    const building = await screen.findByRole('button', { name: /ساختمان 01/ })
    await user.click(building)

    expect(building).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('قورمه سبزی')).toBeInTheDocument()
    expect(screen.getByText('زرشک پلو')).toBeInTheDocument()

    const firstDay = screen.getByRole('button', {
      name: new RegExp(formatDate('2026-12-01')),
    })
    const secondDay = screen.getByRole('button', {
      name: new RegExp(formatDate('2026-12-02')),
    })
    expect(firstDay).toHaveAttribute('aria-expanded', 'false')
    await user.click(firstDay)
    expect(firstDay).toHaveAttribute('aria-expanded', 'true')

    const dayPanel = document.getElementById(firstDay.getAttribute('aria-controls')!)
    expect(dayPanel).not.toBeNull()
    expect(within(dayPanel!).getByText('رزرو فعال').parentElement)
      .toHaveTextContent('۲')
    expect(within(dayPanel!).getByText('تعداد پرس غذا').parentElement)
      .toHaveTextContent('۴')

    await user.click(secondDay)
    expect(firstDay).toHaveAttribute('aria-expanded', 'false')
    expect(secondDay).toHaveAttribute('aria-expanded', 'true')

    await user.click(secondDay)
    expect(secondDay).toHaveAttribute('aria-expanded', 'false')
  })

  it('collapses a building and switches to another without keeping old day details', async () => {
    const user = userEvent.setup()
    mockBuildings()
    renderWithQueryClient(<ReportPage />)

    const first = await screen.findByRole('button', { name: /ساختمان 01/ })
    const second = screen.getByRole('button', { name: /ساختمان 02/ })

    await user.click(first)
    await user.click(screen.getByRole('button', {
      name: new RegExp(formatDate('2026-12-01')),
    }))
    expect(first).toHaveAttribute('aria-expanded', 'true')

    await user.click(second)
    expect(first).toHaveAttribute('aria-expanded', 'false')
    expect(second).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByText('قورمه سبزی')).not.toBeInTheDocument()
    expect(screen.getByText('عدس پلو')).toBeInTheDocument()

    await user.click(second)
    expect(second).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('عدس پلو')).not.toBeInTheDocument()

    await user.click(first)
    const firstDay = screen.getByRole('button', {
      name: new RegExp(formatDate('2026-12-01')),
    })
    expect(firstDay).toHaveAttribute('aria-expanded', 'false')
  })

  it('clears the selected building after fetching a new date range', async () => {
    const user = userEvent.setup()
    let requestCount = 0

    server.use(
      http.get('*/api/v1/reports/daily/buildings', () => {
        requestCount += 1

        return HttpResponse.json(
          requestCount === 1
            ? buildingsResponse
            : {
                buildings: [{
                  building_number: '03',
                  reserved_count: 1,
                  days: [{
                    date: '2026-12-03',
                    food: 'غذای جدید',
                    reserved_count: 1,
                    food_quantity: 1,
                  }],
                }],
              },
        )
      }),
    )

    renderWithQueryClient(<ReportPage />)

    await user.click(
      await screen.findByRole('button', {
        name: /ساختمان 01/,
      }),
    )

    await user.click(
      screen.getByRole('button', { name: 'نمایش گزارش' }),
    )

    expect(
      await screen.findByRole('button', {
        name: /ساختمان 03/,
      }),
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('button', { name: /ساختمان 01/ }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /ساختمان 03/ }))
      .toHaveAttribute('aria-expanded', 'false')

    await waitFor(() => {
      expect(requestCount).toBeGreaterThanOrEqual(2)
    })
  })

  it('shows an empty state when no building has active reservations', async () => {
    mockBuildings({ buildings: [] })
    renderWithQueryClient(<ReportPage />)

    expect(
      await screen.findByText('رزروی برای ساختمان‌ها ثبت نشده'),
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('button', {
        name: /ساختمان \d+/,
      }),
    ).not.toBeInTheDocument()
  })

  it('shows an API error instead of building cards', async () => {
    server.use(
      http.get('*/api/v1/reports/daily/buildings', () =>
        HttpResponse.json(
          { detail: 'خطا در دریافت گزارش ساختمان‌ها' },
          { status: 500 },
        ),
      ),
    )

    renderWithQueryClient(<ReportPage />)

    expect(
      await screen.findByText('خطا در دریافت گزارش ساختمان‌ها'),
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('button', {
        name: /ساختمان \d+/,
      }),
    ).not.toBeInTheDocument()
  })

  it('ignores an older response arriving after the latest report', async () => {
    let releaseFirst: (() => void) | undefined
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    let requests = 0

    server.use(
      http.get('*/api/v1/reports/daily/buildings', async () => {
        requests += 1

        if (requests === 1) {
          await firstGate
          return HttpResponse.json(buildingsResponse)
        }

        return HttpResponse.json({
          buildings: [{
            building_number: '03',
            reserved_count: 5,
            days: [{
              date: '2026-12-03',
              food: 'غذای جدید',
              reserved_count: 5,
              food_quantity: 6,
            }],
          }],
        })
      }),
    )

    renderWithQueryClient(<ReportPage />)

    await waitFor(() => {
      expect(requests).toBe(1)
    })

    const submitButton = screen.getByRole('button', {
      name: 'در حال دریافت…',
    })
    const form = submitButton.closest('form')

    expect(form).not.toBeNull()

    // Submit programmatically to simulate two overlapping requests.
    // The visible submit button is disabled during loading.
    fireEvent.submit(form!)

    expect(
      await screen.findByRole('button', {
        name: /ساختمان 03/,
      }),
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('button', {
        name: /ساختمان 01/,
      }),
    ).not.toBeInTheDocument()

    // Now resolve the older request.
    await act(async () => {
      releaseFirst?.()
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    })

    expect(
      screen.getByRole('button', {
        name: /ساختمان 03/,
      }),
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('button', {
        name: /ساختمان 01/,
      }),
    ).not.toBeInTheDocument()

    expect(requests).toBe(2)
  })

})


describe('Report final count and accordion safety', () => {
  function dayButton(food: string) {
    return screen.getByRole('button', {
      name: new RegExp(food),
    })
  }

  function controlledPanel(button: HTMLElement) {
    const id = button.getAttribute('aria-controls')

    expect(id).toBeTruthy()

    const panel = document.getElementById(id!)

    expect(panel).not.toBeNull()

    return panel!
  }

  it('keeps reservation counts independent from food quantities', async () => {
    const user = userEvent.setup()

    mockBuildings({
      buildings: [
        {
          building_number: '21001',
          reserved_count: 5,
          days: [
            {
              date: '2026-12-01',
              food: 'چلوکباب',
              reserved_count: 2,
              food_quantity: 7,
            },
            {
              date: '2026-12-01',
              food: 'زرشک پلو',
              reserved_count: 3,
              food_quantity: 9,
            },
          ],
        },
        {
          building_number: '21002',
          reserved_count: 4,
          days: [
            {
              date: '2026-12-01',
              food: 'چلوکباب',
              reserved_count: 4,
              food_quantity: 6,
            },
          ],
        },
      ],
    })

    renderWithQueryClient(<ReportPage />)

    const building = await screen.findByRole('button', {
      name: /ساختمان 21001/,
    })

    const total = screen.getByText('مجموع رزروها:')
      .parentElement!

    expect(total).toHaveTextContent(/مجموع رزروها:\s*۹(?![۰-۹0-9])/)
    expect(total).not.toHaveTextContent(/مجموع رزروها:\s*۲۲/)

    await user.click(building)

    const day = dayButton('چلوکباب')

    await user.click(day)

    const panel = controlledPanel(day)

    expect(
      within(panel).getByText('رزرو فعال').parentElement,
    ).toHaveTextContent('۲')

    expect(
      within(panel).getByText('تعداد پرس غذا').parentElement,
    ).toHaveTextContent('۷')

    console.info('REPORT_INDEPENDENT_COUNTS=SUCCESS')
  })

  it('uses server building counts instead of recomputing them from rows', async () => {
    mockBuildings({
      buildings: [
        {
          building_number: '21001',
          reserved_count: 17,
          days: [
            {
              date: '2026-12-01',
              food: 'چلوکباب',
              reserved_count: 2,
              food_quantity: 7,
            },
          ],
        },
        {
          building_number: '21002',
          reserved_count: 8,
          days: [],
        },
      ],
    })

    renderWithQueryClient(<ReportPage />)

    await screen.findByRole('button', {
      name: /ساختمان 21001/,
    })

    const total = screen.getByText('مجموع رزروها:')
      .parentElement!

    expect(total).toHaveTextContent('۲۵')

    expect(total).not.toHaveTextContent('۲۷')

    console.info('REPORT_SERVER_COUNT_AUTHORITY=SUCCESS')
  })

  it('keeps multiple foods on the same day independently expandable', async () => {
    const user = userEvent.setup()

    mockBuildings({
      buildings: [
        {
          building_number: '21001',
          reserved_count: 5,
          days: [
            {
              date: '2026-12-01',
              food: 'چلوکباب',
              reserved_count: 2,
              food_quantity: 7,
            },
            {
              date: '2026-12-01',
              food: 'زرشک پلو',
              reserved_count: 3,
              food_quantity: 9,
            },
          ],
        },
      ],
    })

    renderWithQueryClient(<ReportPage />)

    await user.click(
      await screen.findByRole('button', {
        name: /ساختمان 21001/,
      }),
    )

    const first = dayButton('چلوکباب')
    const second = dayButton('زرشک پلو')

    expect(first.getAttribute('aria-controls'))
      .not.toBe(second.getAttribute('aria-controls'))

    await user.click(first)

    expect(first).toHaveAttribute('aria-expanded', 'true')
    expect(second).toHaveAttribute('aria-expanded', 'false')

    expect(
      within(controlledPanel(first))
        .getByText('تعداد پرس غذا').parentElement,
    ).toHaveTextContent('۷')

    await user.click(second)

    expect(first).toHaveAttribute('aria-expanded', 'false')
    expect(second).toHaveAttribute('aria-expanded', 'true')

    expect(
      within(controlledPanel(second))
        .getByText('تعداد پرس غذا').parentElement,
    ).toHaveTextContent('۹')

    console.info('REPORT_SAME_DAY_FOOD_ISOLATION=SUCCESS')
  })

  it('preserves a building count when daily details are empty', async () => {
    const user = userEvent.setup()

    mockBuildings({
      buildings: [
        {
          building_number: '21001',
          reserved_count: 12,
          days: [],
        },
      ],
    })

    renderWithQueryClient(<ReportPage />)

    const building = await screen.findByRole('button', {
      name: /ساختمان 21001/,
    })

    expect(
      screen.getByText('مجموع رزروها:').parentElement,
    ).toHaveTextContent('۱۲')

    await user.click(building)

    expect(building)
      .toHaveAttribute('aria-expanded', 'true')

    const panel = controlledPanel(building)

    expect(
      within(panel).queryAllByRole('button'),
    ).toHaveLength(0)

    expect(
      screen.getByText('مجموع رزروها:').parentElement,
    ).toHaveTextContent('۱۲')

    console.info('REPORT_EMPTY_BUILDING_SAFE=SUCCESS')
  })

  it('isolates identical date and food keys across buildings', async () => {
    const user = userEvent.setup()

    const day = {
      date: '2026-12-01',
      food: 'چلوکباب',
      reserved_count: 1,
      food_quantity: 3,
    }

    mockBuildings({
      buildings: [
        {
          building_number: '21001',
          reserved_count: 1,
          days: [day],
        },
        {
          building_number: '21002',
          reserved_count: 2,
          days: [{
            ...day,
            reserved_count: 2,
            food_quantity: 8,
          }],
        },
      ],
    })

    renderWithQueryClient(<ReportPage />)

    const firstBuilding = await screen.findByRole('button', {
      name: /ساختمان 21001/,
    })

    const secondBuilding = screen.getByRole('button', {
      name: /ساختمان 21002/,
    })

    await user.click(firstBuilding)

    const firstDay = dayButton('چلوکباب')
    const firstId = firstDay.getAttribute('aria-controls')

    await user.click(firstDay)

    expect(firstDay).toHaveAttribute('aria-expanded', 'true')

    await user.click(secondBuilding)

    const secondDay = dayButton('چلوکباب')

    expect(firstBuilding)
      .toHaveAttribute('aria-expanded', 'false')

    expect(secondDay)
      .toHaveAttribute('aria-expanded', 'false')

    expect(secondDay.getAttribute('aria-controls'))
      .not.toBe(firstId)

    await user.click(secondDay)

    expect(
      within(controlledPanel(secondDay))
        .getByText('تعداد پرس غذا').parentElement,
    ).toHaveTextContent('۸')

    await user.click(firstBuilding)

    expect(dayButton('چلوکباب'))
      .toHaveAttribute('aria-expanded', 'false')

    console.info('REPORT_ACCORDION_KEY_ISOLATION=SUCCESS')
  })
})
