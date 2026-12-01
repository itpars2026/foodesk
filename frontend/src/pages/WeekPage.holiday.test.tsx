import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'

import { server } from '../test/server'
import { addDays, dateToIso, getWeekStart } from '../utils/date'
import WeekPage from './WeekPage'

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

    render(<WeekPage />)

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
})
