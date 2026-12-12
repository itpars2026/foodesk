import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'

import { RESERVATIONS_CHANGED_EVENT } from '@/api/client'
import { server } from '@tests/support/server'
import { addDays, dateToIso, getWeekStart } from '@/utils/date'
import { renderWithQueryClient } from '@tests/support/queryClient'
import WeekPage from '@/pages/WeekPage'
import { reservationEmployee } from '@tests/support/users'

describe('WeekPage organizational holidays', () => {
  it('shows a holiday without a menu in every category', async () => {
    const user = userEvent.setup()
    const holidayDate = dateToIso(addDays(getWeekStart(new Date()), 3))

    server.use(
      http.get('*/api/v1/menu-categories', () =>
        HttpResponse.json([
          { id: 1, name: 'ایرانی', slug: 'iranian', sort_order: 1, is_active: true },
          { id: 2, name: 'فرنگی', slug: 'foreign', sort_order: 2, is_active: true },
        ])
      ),
      http.get('*/api/v1/reservations/weekly', () =>
        HttpResponse.json([])
      ),
      http.get('*/api/v1/reservations/weekly-holidays', () =>
        HttpResponse.json([
          { date: holidayDate, description: 'تعطیلی سازمان' },
        ])
      ),
      http.get('*/api/v1/sides', () => HttpResponse.json([])),
      http.get('*/api/v1/drinks', () => HttpResponse.json([])),
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    expect(
      await screen.findByText('تعطیلی سازمان — در این روز غذا توزیع نمی‌شود.')
    ).toBeInTheDocument()

    expect(
      screen.getByRole('button', { name: 'تعطیل سازمانی' })
    ).toBeDisabled()

    await user.click(screen.getByRole('tab', { name: 'فرنگی' }))

    expect(
      screen.getByText('تعطیلی سازمان — در این روز غذا توزیع نمی‌شود.')
    ).toBeInTheDocument()

    expect(
      screen.getByRole('button', { name: 'تعطیل سازمانی' })
    ).toBeDisabled()
  })

  it('refreshes weekly holidays after reservation changes', async () => {
    const holidayDate = dateToIso(addDays(getWeekStart(new Date()), 3))
    let holidayRequests = 0

    server.use(
      http.get('*/api/v1/menu-categories', () =>
        HttpResponse.json([
          { id: 1, name: 'ایرانی', slug: 'iranian', sort_order: 1, is_active: true },
        ]),
      ),
      http.get('*/api/v1/reservations/weekly', () =>
        HttpResponse.json([]),
      ),
      http.get('*/api/v1/reservations/weekly-holidays', () => {
        holidayRequests += 1
        return HttpResponse.json(
          holidayRequests === 1
            ? []
            : [{ date: holidayDate, description: 'تعطیلی تازه' }],
        )
      }),
      http.get('*/api/v1/sides', () => HttpResponse.json([])),
      http.get('*/api/v1/drinks', () => HttpResponse.json([])),
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await waitFor(() => {
      expect(holidayRequests).toBe(1)
      expect(screen.queryByText(
        'تعطیلی تازه — در این روز غذا توزیع نمی‌شود.',
      )).not.toBeInTheDocument()
    })

    await act(async () => {
      window.dispatchEvent(new Event(RESERVATIONS_CHANGED_EVENT))
    })

    expect(await screen.findByText(
      'تعطیلی تازه — در این روز غذا توزیع نمی‌شود.',
    )).toBeInTheDocument()

    expect(holidayRequests).toBe(2)
  })
})
