import { deferred } from '@tests/support/deferred'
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

import type { WeeklyMenu } from '@/api/types'
import { server } from '@tests/support/server'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { dateToIso, getWeekStart } from '@/utils/date'

import WeekPage from '@/pages/WeekPage'
import { reservationEmployee } from '@tests/support/users'

const menu: WeeklyMenu = {
  id: 101,
  date: dateToIso(getWeekStart(new Date())),
  category: {
    id: 1,
    name: 'ایرانی',
    slug: 'iranian',
    sort_order: 1,
    is_active: true,
  },
  food_name: 'غذای آزمایشی',
  food_price: 100000,
  pricing_status: 'ready',
  food_image: null,
  food_image_data: {
    url: '/static/images/defaults/default-food.webp',
    alt: 'غذای آزمایشی',
  },
  reservation: null,
  can_reserve: true,
  is_holiday: false,
  holiday_description: null,
}

const reservedMenu: WeeklyMenu = {
  ...menu,
  reservation: {
    id: 301,
    menu: 101,
    menu_date: menu.date,
    food_name: menu.food_name,
    status: 'res',
    current_item: null,
    history: [],
    total_price: 100000,
  },
}

function setupMenu(weeklyMenu: WeeklyMenu) {
  server.use(
    http.get('*/api/v1/reservations/weekly', () =>
      HttpResponse.json([weeklyMenu]),
    ),

    http.get('*/api/v1/sides', () =>
      HttpResponse.json([]),
    ),

    http.get('*/api/v1/drinks', () =>
      HttpResponse.json([]),
    ),

    http.get('*/api/v1/auth/profile', () =>
      HttpResponse.json({
        personnel_number: '1001',
        building: 7,
        building_number: '07',
        department: null,
        department_number: null,
      }),
    ),

    http.get('*/api/v1/auth/profile-options', () =>
      HttpResponse.json({
        buildings: [{ id: 7, number: '07' }],
        departments: [],
      }),
    ),
  )
}


describe('Reservation dialog mutation safety', () => {
  it('prevents duplicate submissions before the first POST completes', async () => {
    const user = userEvent.setup()
    const response = deferred()

    let requests = 0

    setupMenu(menu)

    server.use(
      http.post('*/api/v1/reservations', async () => {
        requests += 1
        await response.promise

        return HttpResponse.json([], { status: 201 })
      }),
    )

    try {
      renderWithQueryClient(<WeekPage user={reservationEmployee} />)

      await user.click(
        await screen.findByRole('button', {
          name: 'انتخاب غذا',
        }),
      )

      await waitFor(() => {
        expect(
          screen.getByRole('combobox', {
            name: 'ساختمان محل تحویل',
          }),
        ).toHaveValue('7')
      })

      const submit = screen.getByRole('button', {
        name: 'ثبت رزرو',
      })

      const form = submit.closest('form')

      expect(form).not.toBeNull()

      act(() => {
        fireEvent.submit(form!)
        fireEvent.submit(form!)
      })

      await waitFor(() => {
        expect(requests).toBe(1)
      })

      response.resolve()

      expect(
        await screen.findByRole('heading', {
          name: 'رزرو ثبت شد',
        }),
      ).toBeInTheDocument()

      expect(requests).toBe(1)
    } finally {
      response.resolve()
    }
  })

  it('shows a successful cancellation', async () => {
    const user = userEvent.setup()
    let requests = 0

    setupMenu(reservedMenu)

    server.use(
      http.post(
        '*/api/v1/reservations/301/cancel',
        () => {
          requests += 1

          return HttpResponse.json({
            id: 301,
            status: 'can',
          })
        },
      ),
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await user.click(
      await screen.findByRole('button', {
        name: 'ویرایش / لغو',
      }),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'لغو غذای این روز',
      }),
    )

    expect(
      await screen.findByRole('heading', {
        name: 'رزرو لغو شد',
      }),
    ).toBeInTheDocument()

    expect(requests).toBe(1)
  })

  it('keeps the dialog open when cancellation fails', async () => {
    const user = userEvent.setup()
    let requests = 0

    setupMenu(reservedMenu)

    server.use(
      http.post(
        '*/api/v1/reservations/301/cancel',
        () => {
          requests += 1

          return HttpResponse.json(
            { detail: 'لغو رزرو امکان‌پذیر نیست.' },
            { status: 400 },
          )
        },
      ),
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await user.click(
      await screen.findByRole('button', {
        name: 'ویرایش / لغو',
      }),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'لغو غذای این روز',
      }),
    )

    const dialog = screen.getByRole('dialog')

    expect(
      await within(dialog).findByText(
        'لغو رزرو امکان‌پذیر نیست.',
      ),
    ).toBeInTheDocument()

    expect(
      within(dialog).queryByRole('heading', {
        name: 'رزرو لغو شد',
      }),
    ).not.toBeInTheDocument()

    expect(
      within(dialog).getByRole('button', {
        name: 'لغو غذای این روز',
      }),
    ).toBeEnabled()

    expect(requests).toBe(1)
  })

  it('closes the test mutation scope when the provider unmounts', async () => {
    setupMenu(menu)

    const view = renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await screen.findByRole('button', {
      name: 'انتخاب غذا',
    })

    expect(view.mutationScope.isActive()).toBe(true)

    view.unmount()

    await waitFor(() => {
      expect(view.mutationScope.isActive()).toBe(false)
    })
  })
})


describe('Cancellation during pricing API failure', () => {
  it('allows cancellation but prevents saving without valid pricing', async () => {
    const user = userEvent.setup()

    let cancellationRequests = 0
    let updateRequests = 0

    setupMenu(reservedMenu)

    server.use(
      http.get(
        '*/api/v1/reservations/monthly-pricing',
        () => HttpResponse.json(
          { detail: 'Pricing API unavailable.' },
          { status: 503 },
        ),
      ),

      http.patch('*/api/v1/reservations/301', () => {
        updateRequests += 1

        return HttpResponse.json(reservedMenu.reservation)
      }),

      http.post('*/api/v1/reservations/301/cancel', () => {
        cancellationRequests += 1

        return HttpResponse.json({
          id: 301,
          status: 'can',
        })
      }),
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await user.click(
      await screen.findByRole('button', {
        name: 'ویرایش / لغو',
      }),
    )

    const dialog = screen.getByRole('dialog')

    expect(
      await within(dialog).findByText(
        'قیمت‌های ماهانه هنوز آماده نیستند.',
      ),
    ).toBeInTheDocument()

    expect(
      within(dialog).getByRole('button', {
        name: 'ذخیره',
      }),
    ).toBeDisabled()

    const cancelButton = within(dialog).getByRole('button', {
      name: 'لغو غذای این روز',
    })

    expect(cancelButton).toBeEnabled()

    await user.click(cancelButton)

    expect(
      await screen.findByRole('heading', {
        name: 'رزرو لغو شد',
      }),
    ).toBeInTheDocument()

    expect(cancellationRequests).toBe(1)
    expect(updateRequests).toBe(0)

    console.info('CANCELLATION_WITHOUT_PRICING_API=SUCCESS')
  })
})
