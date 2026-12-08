import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { RESERVATIONS_CHANGED_EVENT } from '@/api/client'
import ReportPage from '@/pages/ReportPage'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

const base = '*/api/v1'

function setupReports() {
  const requests = {
    buildings: 0,
    export: 0,
  }

  const ranges: Array<{
    from: string | null
    to: string | null
  }> = []

  server.use(
    http.get(
      `${base}/reports/daily/buildings`,
      ({ request }) => {
        requests.buildings += 1

        const url = new URL(request.url)

        ranges.push({
          from: url.searchParams.get('from'),
          to: url.searchParams.get('to'),
        })

        return HttpResponse.json({
          buildings: [
            {
              building_number: '21001',
              reserved_count: 5,
              days: [
                {
                  date: '2026-12-05',
                  food: 'چلوکباب',
                  reserved_count: 5,
                  food_quantity: 7,
                },
              ],
            },
            {
              building_number: '21002',
              reserved_count: 3,
              days: [
                {
                  date: '2026-12-06',
                  food: 'زرشک پلو',
                  reserved_count: 3,
                  food_quantity: 4,
                },
              ],
            },
          ],
        })
      },
    ),
  )

  return { requests, ranges }
}

async function openReport() {
  const mock = setupReports()
  const user = userEvent.setup()

  const view = renderWithQueryClient(<ReportPage />)

  await screen.findByRole('button', {
    name: /ساختمان 21001/,
  })

  return {
    ...view,
    ...mock,
    user,
  }
}

describe('Report HTTP request baseline', () => {
  it('measures initial report loading', async () => {
    const { requests, ranges } = await openReport()

    expect(requests.buildings).toBe(1)

    expect(ranges).toHaveLength(1)

    expect(ranges[0].from).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    )

    expect(ranges[0].to).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    )

    console.info(
      'BASELINE_REPORT_INITIAL=' +
      JSON.stringify(requests),
    )
  })

  it('measures repeated explicit report refreshes', async () => {
    const { requests, user } = await openReport()

    for (let index = 0; index < 5; index += 1) {
      await user.click(
        screen.getByRole('button', {
          name: 'نمایش گزارش',
        }),
      )

      await waitFor(() => {
        expect(requests.buildings).toBe(index + 2)

        expect(
          screen.getByRole('button', {
            name: 'نمایش گزارش',
          }),
        ).toBeEnabled()
      })
    }

    expect(requests.buildings).toBe(6)

    console.info(
      'BASELINE_REPORT_FIVE_REFRESHES=' +
      JSON.stringify(requests),
    )
  })

  it('does not request new reports when expanding buildings and days', async () => {
    const { requests, user } = await openReport()

    await user.click(
      screen.getByRole('button', {
        name: /ساختمان 21001/,
      }),
    )

    await user.click(
      screen.getByRole('button', {
        name: /چلوکباب/,
      }),
    )

    expect(
      screen.getByText('تعداد پرس غذا'),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', {
        name: /ساختمان 21002/,
      }),
    )

    await user.click(
      screen.getByRole('button', {
        name: /زرشک پلو/,
      }),
    )

    expect(
      screen.getByText('تعداد پرس غذا'),
    ).toBeInTheDocument()

    expect(requests.buildings).toBe(1)

    console.info(
      'BASELINE_REPORT_EXPAND_DETAILS=' +
      JSON.stringify(requests),
    )
  })
})

describe('Report query UI integration', () => {
  it('stores the applied report in the private query cache', async () => {
    const {
      queryClient,
      requests,
      ranges,
    } = await openReport()

    expect(requests.buildings).toBe(1)

    const { from, to } = ranges[0]

    const cached = queryClient.getQueryData([
      'private',
      'reports',
      'buildings',
      from,
      to,
    ])

    expect(cached).toMatchObject({
      buildings: [
        {
          building_number: '21001',
          reserved_count: 5,
        },
        {
          building_number: '21002',
          reserved_count: 3,
        },
      ],
    })

    console.info(
      'REPORT_UI_PRIVATE_CACHE=SUCCESS',
    )
  })

  it('does not display cached report data while refreshing', async () => {
    const { user, queryClient } =
      await openReport()

    let release!: () => void

    const pending = new Promise<void>(
      (resolve) => {
        release = resolve
      },
    )

    server.use(
      http.get(
        `${base}/reports/daily/buildings`,
        async () => {
          await pending

          return HttpResponse.json({
            buildings: [
              {
                building_number: '21003',
                reserved_count: 12,
                days: [],
              },
            ],
          })
        },
      ),
    )

    try {
      await user.click(
        screen.getByRole('button', {
          name: 'نمایش گزارش',
        }),
      )

      await waitFor(() => {
        expect(
          queryClient.isFetching(),
        ).toBe(1)
      })

      expect(
        screen.queryByRole('button', {
          name: /ساختمان 21001/,
        }),
      ).not.toBeInTheDocument()

      expect(
        screen.getByRole('button', {
          name: 'در حال دریافت…',
        }),
      ).toBeDisabled()

      release()

      expect(
        await screen.findByRole('button', {
          name: /ساختمان 21003/,
        }),
      ).toBeInTheDocument()

      expect(
        screen.queryByRole('button', {
          name: /ساختمان 21001/,
        }),
      ).not.toBeInTheDocument()

      console.info(
        'REPORT_STALE_DATA_HIDDEN=SUCCESS',
      )
    } finally {
      release()
    }
  })

  it('does not display a previous report after a failed refresh', async () => {
    const { user } = await openReport()

    server.use(
      http.get(
        `${base}/reports/daily/buildings`,
        () =>
          HttpResponse.json(
            {
              detail: 'تازه‌سازی گزارش ناموفق بود',
            },
            { status: 503 },
          ),
      ),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'نمایش گزارش',
      }),
    )

    await screen.findByText(
      'تازه‌سازی گزارش ناموفق بود',
    )

    expect(
      screen.queryByRole('button', {
        name: /ساختمان 21001/,
      }),
    ).not.toBeInTheDocument()

    expect(
      screen.queryByText('مجموع رزروها:'),
    ).not.toBeInTheDocument()

    console.info(
      'REPORT_FAILED_REFRESH_FAILS_CLOSED=SUCCESS',
    )
  })

  it('clears expanded building and day state after refreshing', async () => {
    const { user } = await openReport()

    const first = screen.getByRole(
      'button',
      { name: /ساختمان 21001/ },
    )

    await user.click(first)

    await user.click(
      screen.getByRole('button', {
        name: /چلوکباب/,
      }),
    )

    expect(
      screen.getByText('تعداد پرس غذا'),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', {
        name: 'نمایش گزارش',
      }),
    )

    const refreshed =
      await screen.findByRole('button', {
        name: /ساختمان 21001/,
      })

    expect(refreshed).toHaveAttribute(
      'aria-expanded',
      'false',
    )

    expect(
      screen.queryByText('تعداد پرس غذا'),
    ).not.toBeInTheDocument()

    console.info(
      'REPORT_EXPANDED_STATE_RESET=SUCCESS',
    )
  })
})

describe('Report Excel UI eligibility', () => {
  it('disables Excel while the initial report is loading', async () => {
    const { requests } = setupReports()

    let release!: () => void

    const pending = new Promise<void>(
      (resolve) => {
        release = resolve
      },
    )

    server.use(
      http.get(
        `${base}/reports/daily/buildings`,
        async () => {
          requests.buildings += 1

          await pending

          return HttpResponse.json({
            buildings: [],
          })
        },
      ),
    )

    try {
      renderWithQueryClient(<ReportPage />)

      await waitFor(() => {
        expect(requests.buildings).toBe(1)
      })

      expect(
        screen.getByRole('button', {
          name: 'خروجی Excel',
        }),
      ).toBeDisabled()

      release()

      await waitFor(() => {
        expect(
          screen.getByRole('button', {
            name: 'خروجی Excel',
          }),
        ).toBeEnabled()
      })
    } finally {
      release()
    }
  })

  it('disables Excel after a failed report refresh', async () => {
    const { user, requests } =
      await openReport()

    server.use(
      http.get(
        `${base}/reports/daily/buildings`,
        () =>
          HttpResponse.json(
            {
              detail: 'خطای دریافت گزارش',
            },
            { status: 503 },
          ),
      ),

      http.get(
        `${base}/reports/daily/export`,
        () => {
          requests.export += 1

          return new HttpResponse(null)
        },
      ),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'نمایش گزارش',
      }),
    )

    await screen.findByText(
      'خطای دریافت گزارش',
    )

    const excelButton = screen.getByRole(
      'button',
      { name: 'خروجی Excel' },
    )

    expect(excelButton).toBeDisabled()

    await user.click(excelButton)

    expect(requests.export).toBe(0)

    console.info(
      'REPORT_EXCEL_FAILED_REPORT_BLOCKED=SUCCESS',
    )
  })

  it('enables Excel again after a successful recovery', async () => {
    const { user } = await openReport()

    server.use(
      http.get(
        `${base}/reports/daily/buildings`,
        () =>
          HttpResponse.json(
            {
              detail: 'خطای موقت گزارش',
            },
            { status: 503 },
          ),
      ),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'نمایش گزارش',
      }),
    )

    await screen.findByText(
      'خطای موقت گزارش',
    )

    expect(
      screen.getByRole('button', {
        name: 'خروجی Excel',
      }),
    ).toBeDisabled()

    setupReports()

    await user.click(
      screen.getByRole('button', {
        name: 'نمایش گزارش',
      }),
    )

    await screen.findByRole('button', {
      name: /ساختمان 21001/,
    })

    expect(
      screen.getByRole('button', {
        name: 'خروجی Excel',
      }),
    ).toBeEnabled()

    console.info(
      'REPORT_EXCEL_ERROR_RECOVERY=SUCCESS',
    )
  })
})

describe('Report reservation event integration', () => {
  it('refreshes an active report when reservations change', async () => {
    const { requests } = await openReport()

    server.use(
      http.get(
        `${base}/reports/daily/buildings`,
        () => {
          requests.buildings += 1

          return HttpResponse.json({
            buildings: [
              {
                building_number: '21003',
                reserved_count: 12,
                days: [],
              },
            ],
          })
        },
      ),
    )

    window.dispatchEvent(
      new Event(RESERVATIONS_CHANGED_EVENT),
    )

    expect(
      await screen.findByRole('button', {
        name: /ساختمان 21003/,
      }),
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('button', {
        name: /ساختمان 21001/,
      }),
    ).not.toBeInTheDocument()

    expect(requests.buildings).toBe(2)

    console.info(
      'REPORT_ACTIVE_RESERVATION_EVENT_REFRESH=SUCCESS',
    )
  })
})
