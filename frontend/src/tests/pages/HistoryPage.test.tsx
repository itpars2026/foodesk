import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { waitFor } from '@testing-library/react'

import { RESERVATIONS_CHANGED_EVENT } from '@/api/client'
import * as apiModule from '@/api/client'
import type { Reservation, ReservationItem } from '@/api/types'
import { mockSubsidyFeature, renderWithBranding } from '@tests/support/featureFlags'
import { server } from '@tests/support/server'
import HistoryPage from '@/pages/HistoryPage'
import { SessionQueryProvider } from '@/app/sessionQueryProvider'
import { renderWithQueryClient } from '@tests/support/queryClient'

const baseItem: ReservationItem = {
  id: 501,
  building: 8,
  building_number_snapshot: '08',
  side_items: [],
  drink_items: [],
  side: null,
  side_name: null,
  drink: null,
  drink_name: null,
  food_price: 100_000,
  side_price: 0,
  drink_price: 0,
  food_quantity: 2,
  side_quantity: 0,
  drink_quantity: 0,
  is_current: true,
  is_cancelled: false,
  total_price: 200_000,
  datetime_created: '2026-11-11T08:00:00Z',
  datetime_modified: '2026-11-11T08:00:00Z',
}

function mockHistory(reservations: Reservation[]) {
  server.use(
    http.get('*/api/v1/reservations', () =>
      HttpResponse.json(reservations),
    ),
    http.get('*/api/v1/reservations/history-subsidies', () =>
      HttpResponse.json({ months: [] }),
    ),
  )
}

describe('HistoryPage reservation snapshots', () => {
  it('displays all selected sides and drinks from historical snapshots', async () => {
    const user = userEvent.setup()

    const item: ReservationItem = {
      ...baseItem,
      side_items: [
        {
          side: 11,
          side_name: 'سالاد شیرازی',
          quantity: 2,
          unit_price: 20_000,
          total_price: 40_000,
        },
        {
          side: 12,
          side_name: 'ماست و موسیر',
          quantity: 1,
          unit_price: 15_000,
          total_price: 15_000,
        },
      ],
      drink_items: [
        {
          drink: 21,
          drink_name: 'نوشابه',
          quantity: 2,
          unit_price: 18_000,
          total_price: 36_000,
        },
      ],
      side_price: 55_000,
      drink_price: 36_000,
      side_quantity: 3,
      drink_quantity: 2,
      total_price: 291_000,
    }

    mockHistory([{
      id: 301,
      menu: 101,
      menu_date: '2026-11-12',
      food_name: 'قورمه سبزی',
      status: 'res',
      current_item: item,
      history: [item],
      total_price: 291_000,
    }])

    renderWithQueryClient(<HistoryPage />)

    expect(await screen.findByText('قورمه سبزی')).toBeInTheDocument()
    expect(screen.getByText('رزرو فعال')).toBeInTheDocument()

    const monthSummary = screen.getByLabelText('باز کردن خلاصه ماه')
    const monthDetails = monthSummary.closest('details')

    expect(monthDetails).not.toHaveAttribute('open')

    await user.click(monthSummary)

    expect(monthDetails).toHaveAttribute('open')

    await user.click(screen.getByText('مشاهده رزروهای ماه'))

    const details = screen.getByText(/جزئیات و سوابق/)
    await user.click(details)

    const panel = details.closest('details')
    expect(panel).not.toBeNull()
    if (!panel) throw new Error('History details not found')

    expect(within(panel).getByText(/سالاد شیرازی ×/)).toBeInTheDocument()
    expect(within(panel).getByText(/ماست و موسیر ×/)).toBeInTheDocument()
    expect(within(panel).getByText(/نوشابه ×/)).toBeInTheDocument()
    expect(screen.getByText('ساختمان 08')).toBeInTheDocument()
    expect(screen.getByText(/غذای اصلی:.*۲۰۰/)).toBeInTheDocument()
    expect(
      within(panel).queryByText('ساختمان 08'),
    ).not.toBeInTheDocument()

    expect(
      within(panel).queryByText('بدون پیش‌غذا و نوشیدنی'),
    ).not.toBeInTheDocument()
  })

  it('supports legacy selections and cancelled versions', async () => {
    const user = userEvent.setup()

    // Undefined array fields are omitted from JSON,
    // representing a response from the legacy API.
    const legacyItem = {
      ...baseItem,
      id: 601,
      side_items: undefined,
      drink_items: undefined,
      side: 11,
      side_name: 'سالاد قدیمی',
      side_quantity: 1,
      side_price: 12_000,
      food_quantity: 1,
      total_price: 112_000,
      is_current: false,
    }

    const cancelledItem: ReservationItem = {
      ...baseItem,
      id: 602,
      is_cancelled: true,
      total_price: 0,
      datetime_created: '2026-11-11T09:00:00Z',
    }

    mockHistory([{
      id: 401,
      menu: 102,
      menu_date: '2026-11-13',
      food_name: 'زرشک پلو',
      status: 'can',
      current_item: cancelledItem,
      history: [
        legacyItem as unknown as ReservationItem,
        cancelledItem,
      ],
      total_price: 0,
    }])

    renderWithQueryClient(<HistoryPage />)

    expect(await screen.findByText('زرشک پلو')).toBeInTheDocument()
    expect(screen.getByText('لغو شده')).toBeInTheDocument()

    const monthSummary = screen.getByLabelText('باز کردن خلاصه ماه')
    const monthDetails = monthSummary.closest('details')

    expect(monthDetails).not.toHaveAttribute('open')

    await user.click(monthSummary)

    expect(monthDetails).toHaveAttribute('open')

    await user.click(screen.getByText('مشاهده رزروهای ماه'))
    await user.click(screen.getByText(/جزئیات و سوابق/))

    expect(screen.getByText(/سالاد قدیمی ×/)).toBeInTheDocument()
    expect(screen.getByText('لغو رزرو')).toBeInTheDocument()
    const cancellation = screen.getByText('لغو رزرو').closest('li')

    expect(cancellation).not.toBeNull()

    if (!cancellation) {
      throw new Error('Cancellation history item not found')
    }

    expect(
      within(cancellation).getByText(/رویداد لغو رزرو است/),
    ).toBeInTheDocument()

    expect(
      within(cancellation).queryByText(/غذای اصلی/),
    ).not.toBeInTheDocument()

    expect(
      within(cancellation).queryByText('بدون پیش‌غذا و نوشیدنی'),
    ).not.toBeInTheDocument()
  })
  it('does not request subsidy history when disabled', async () => {
    let subsidyRequests = 0

    mockHistory([{
      id: 702,
      menu: 101,
      menu_date: '2026-11-12',
      food_name: 'غذای آزمایشی',
      status: 'res',
      current_item: baseItem,
      history: [baseItem],
      total_price: 200_000,
    }])

    mockSubsidyFeature(false)

    server.use(
      http.get('*/api/v1/reservations/history-subsidies', () => {
        subsidyRequests += 1
        return HttpResponse.json({
          months: [{
            jalali_month: '1405-08',
            status: 'دریافت یارانه',
          }],
        })
      }),
    )

    renderWithBranding(
      <SessionQueryProvider userId={1}>
        <HistoryPage />
      </SessionQueryProvider>,
    )

    expect(
      await screen.findByText('غذای آزمایشی'),
    ).toBeInTheDocument()

    await waitFor(() => {
      expect(subsidyRequests).toBe(0)
    })

    expect(
      screen.queryByText('دریافت یارانه'),
    ).not.toBeInTheDocument()
  })

  it.each([
    ['دریافت یارانه', 'دریافت یارانه'],
    ['پرداخت آزاد', 'پرداخت آزاد'],
    ['بدون سفارش', 'بدون سفارش'],
  ])('displays monthly subsidy status: %s', async (_case, status) => {
    const cancelled = status === 'بدون سفارش'

    const item: ReservationItem = {
      ...baseItem,
      is_cancelled: cancelled,
      total_price: cancelled ? 0 : 200_000,
    }

    mockHistory([{
      id: 700,
      menu: 101,
      menu_date: '2026-11-12',
      food_name: 'غذای آزمایشی',
      status: cancelled ? 'can' : 'res',
      current_item: item,
      history: [item],
      total_price: cancelled ? 0 : 200_000,
    }])

    server.use(
      http.get('*/api/v1/reservations/history-subsidies', () =>
        HttpResponse.json({
          months: [{
            jalali_month: '1405-08',
            status,
          }],
        }),
      ),
    )

    mockSubsidyFeature(true)
    renderWithBranding(
      <SessionQueryProvider userId={1}>
        <HistoryPage />
      </SessionQueryProvider>,
    )

    expect(
      await screen.findByText(status),
    ).toBeInTheDocument()
  })

  it('keeps reservation history visible when subsidy API fails', async () => {
    mockHistory([{
      id: 701,
      menu: 101,
      menu_date: '2026-11-12',
      food_name: 'غذای آزمایشی',
      status: 'res',
      current_item: baseItem,
      history: [baseItem],
      total_price: 200_000,
    }])

    server.use(
      http.get('*/api/v1/reservations/history-subsidies', () =>
        HttpResponse.json(
          { detail: 'Service unavailable' },
          { status: 503 },
        ),
      ),
    )

    renderWithQueryClient(<HistoryPage />)

    expect(
      await screen.findByText('غذای آزمایشی'),
    ).toBeInTheDocument()

    expect(
      screen.queryByText('دریافت یارانه'),
    ).not.toBeInTheDocument()
  })


  it('refreshes reservation status after reservation changes', async () => {
    let historyRequests = 0

    const reservation: Reservation = {
      id: 901,
      menu: 101,
      menu_date: '2026-11-12',
      food_name: 'غذای تست تازه‌سازی',
      status: 'res',
      current_item: baseItem,
      history: [baseItem],
      total_price: 200_000,
    }

    server.use(
      http.get('*/api/v1/reservations', () => {
        historyRequests += 1

        if (historyRequests === 1) {
          return HttpResponse.json([reservation])
        }

        return HttpResponse.json([{
          ...reservation,
          status: 'can',
          total_price: 0,
          current_item: {
            ...baseItem,
            is_cancelled: true,
            total_price: 0,
          },
        }])
      }),
    )

    renderWithQueryClient(<HistoryPage />)

    expect(await screen.findByText(
      'غذای تست تازه‌سازی',
    )).toBeInTheDocument()

    expect(screen.getByText('رزرو فعال')).toBeInTheDocument()

    await act(async () => {
      window.dispatchEvent(new Event(RESERVATIONS_CHANGED_EVENT))
    })

    await waitFor(() => {
      expect(historyRequests).toBe(2)
      expect(screen.queryByText('رزرو فعال')).not.toBeInTheDocument()
    })
  })

  it('ignores stale reservation responses after a newer refresh', async () => {
    const reservation: Reservation = {
      id: 902,
      menu: 101,
      menu_date: '2026-11-12',
      food_name: 'رزرو قدیمی آزمایشی',
      status: 'res',
      current_item: baseItem,
      history: [baseItem],
      total_price: 200_000,
    }

    let resolveOld!: (value: Reservation[]) => void
    const oldResponse = new Promise<Reservation[]>((resolve) => {
      resolveOld = resolve
    })

    const freshReservation: Reservation = {
      ...reservation,
      food_name: 'رزرو جدید آزمایشی',
    }

    const apiSpy = vi.spyOn(apiModule, 'api')

    apiSpy
      .mockImplementationOnce(<T,>() => oldResponse as Promise<T>)
      .mockImplementationOnce(<T,>() =>
        Promise.resolve([freshReservation]) as Promise<T>,
      )

    try {
      renderWithQueryClient(<HistoryPage />)

      await waitFor(() => {
        expect(apiSpy).toHaveBeenCalledTimes(1)
      })

      await act(async () => {
        window.dispatchEvent(new Event(RESERVATIONS_CHANGED_EVENT))
      })

      expect(await screen.findByText(
        'رزرو جدید آزمایشی',
      )).toBeInTheDocument()

      await act(async () => {
        resolveOld([reservation])
        await oldResponse
      })

      expect(screen.getByText(
        'رزرو جدید آزمایشی',
      )).toBeInTheDocument()

      expect(screen.queryByText(
        'رزرو قدیمی آزمایشی',
      )).not.toBeInTheDocument()

      expect(apiSpy).toHaveBeenCalledTimes(2)
    } finally {
      resolveOld([reservation])
      apiSpy.mockRestore()
    }
  })

  it('preserves previous reservations when refresh fails', async () => {
    let historyRequests = 0

    const reservation: Reservation = {
      id: 903,
      menu: 101,
      menu_date: '2026-11-12',
      food_name: 'رزرو محفوظ آزمایشی',
      status: 'res',
      current_item: baseItem,
      history: [baseItem],
      total_price: 200_000,
    }

    server.use(
      http.get('*/api/v1/reservations', () => {
        historyRequests += 1

        if (historyRequests === 2) {
          return HttpResponse.json(
            { detail: 'خطای آزمایشی تازه‌سازی' },
            { status: 503 },
          )
        }

        return HttpResponse.json([reservation])
      }),
    )

    renderWithQueryClient(<HistoryPage />)

    expect(await screen.findByText(
      'رزرو محفوظ آزمایشی',
    )).toBeInTheDocument()

    await act(async () => {
      window.dispatchEvent(new Event(RESERVATIONS_CHANGED_EVENT))
    })

    expect(await screen.findByText(
      'خطای آزمایشی تازه‌سازی',
    )).toBeInTheDocument()

    expect(await screen.findByText(
      'رزرو محفوظ آزمایشی',
    )).toBeInTheDocument()

    expect(screen.getByText('رزرو فعال')).toBeInTheDocument()
    expect(historyRequests).toBe(2)

    await act(async () => {
      window.dispatchEvent(new Event(RESERVATIONS_CHANGED_EVENT))
    })

    await waitFor(() => {
      expect(historyRequests).toBe(3)
      expect(screen.queryByText(
        'خطای آزمایشی تازه‌سازی',
      )).not.toBeInTheDocument()
      expect(screen.getByText(
        'رزرو محفوظ آزمایشی',
      )).toBeInTheDocument()
    })
  })
})

describe('History Excel final UI eligibility', () => {
  it('blocks Excel after a failed history refresh and enables it after recovery', async () => {
    const reservations: Reservation[] = [{
      id: 301,
      menu: 101,
      menu_date: '2026-11-12',
      food_name: 'قورمه سبزی',
      status: 'res',
      current_item: baseItem,
      history: [baseItem],
      total_price: 200_000,
    }]

    let failed = false
    let historyRequests = 0
    let exportRequests = 0

    server.use(
      http.get('*/api/v1/reservations', () => {
        historyRequests += 1

        return failed
          ? HttpResponse.json(
              { detail: 'Unavailable' },
              { status: 503 },
            )
          : HttpResponse.json(reservations)
      }),

      http.get(
        '*/api/v1/reservations/history-export',
        () => {
          exportRequests += 1

          return new HttpResponse(
            new Uint8Array([80, 75, 3, 4]),
          )
        },
      ),
    )

    const { queryClient } =
      renderWithQueryClient(<HistoryPage />)

    await screen.findByText('قورمه سبزی')

    const excelButton = () =>
      screen.getByRole('button', {
        name: 'دانلود Excel تمام سوابق',
      })

    expect(excelButton()).toBeEnabled()

    failed = true

    await act(async () => {
      window.dispatchEvent(
        new Event(RESERVATIONS_CHANGED_EVENT),
      )
    })

    await waitFor(() => {
      expect(historyRequests).toBe(2)
      expect(excelButton()).toBeDisabled()
    })

    await waitFor(() => {
      expect(
        queryClient.getQueryState([
          'private',
          'reservations',
          'history',
        ])?.status,
      ).toBe('error')
    })

    await userEvent.setup().click(excelButton())

    expect(exportRequests).toBe(0)

    console.info(
      'HISTORY_EXCEL_FAILED_REFRESH_BLOCKED=SUCCESS',
    )

    failed = false

    await act(async () => {
      window.dispatchEvent(
        new Event(RESERVATIONS_CHANGED_EVENT),
      )
    })

    await waitFor(() => {
      expect(historyRequests).toBe(3)
      expect(excelButton()).toBeEnabled()
    })

    expect(exportRequests).toBe(0)

    console.info(
      'HISTORY_EXCEL_REFRESH_RECOVERY=SUCCESS',
    )
  })
})
