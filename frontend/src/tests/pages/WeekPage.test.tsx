import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'

import type { WeeklyMenu } from '@/api/types'
import { server } from '@tests/support/server'
import { monthlyPricingResponse } from '@tests/support/handlers'
import { dateToIso, getWeekStart } from '@/utils/date'
import { renderWithQueryClient } from '@tests/support/queryClient'
import WeekPage from '@/pages/WeekPage'
import { reservationEmployee } from '@tests/support/users'

const menu: WeeklyMenu = {
  id: 101,
  category: {
    id: 1,
    name: 'ایرانی',
    slug: 'iranian',
    sort_order: 1,
    is_active: true,
  },
  date: dateToIso(getWeekStart(new Date())),
  food_name: 'غذای آزمایشی',
  food_image: null,
  food_image_data: {
    url: '/static/images/defaults/default-food.webp',
    alt: 'غذای آزمایشی',
  },
  food_price: 100_000,
  pricing_status: 'ready',
  reservation: null,
  can_reserve: true,
  is_holiday: false,
  holiday_description: null,
}

describe('ReservationDialog building selection', () => {
  it('defaults to the employee profile building and sends it in POST', async () => {
    const user = userEvent.setup()
    let submittedBody: unknown = null

    server.use(
      http.get('*/api/v1/reservations/weekly', () =>
        HttpResponse.json([menu]),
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
          buildings: [
            { id: 7, number: '07' },
            { id: 8, number: '08' },
          ],
          departments: [],
        }),
      ),
      http.post('*/api/v1/reservations', async ({ request }) => {
        submittedBody = await request.json()
        return HttpResponse.json([], { status: 201 })
      }),
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await user.click(
      await screen.findByRole('button', { name: 'انتخاب غذا' }),
    )

    const buildingSelect = await screen.findByRole('combobox', {
      name: 'ساختمان محل تحویل',
    })

    await waitFor(() => {
      expect(buildingSelect).toHaveValue('7')
    })

    await user.click(
      screen.getByRole('button', { name: 'ثبت رزرو' }),
    )

    await waitFor(() => {
      expect(submittedBody).toEqual({
        reservations: [
          {
            menu: 101,
            building: 7,
            food_quantity: 1,
            sides: [],
            drinks: [],
          },
        ],
      })
    })
  })

  it('allows overriding the profile building without updating the profile', async () => {
    const user = userEvent.setup()
    let submittedBody: unknown = null
    let profilePatchCount = 0

    server.use(
      http.get('*/api/v1/reservations/weekly', () =>
        HttpResponse.json([menu]),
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
          buildings: [
            { id: 7, number: '07' },
            { id: 8, number: '08' },
          ],
          departments: [],
        }),
      ),
      http.patch('*/api/v1/auth/profile', () => {
        profilePatchCount += 1
        return HttpResponse.json({}, { status: 200 })
      }),
      http.post('*/api/v1/reservations', async ({ request }) => {
        submittedBody = await request.json()
        return HttpResponse.json([], { status: 201 })
      }),
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await user.click(
      await screen.findByRole('button', { name: 'انتخاب غذا' }),
    )

    const buildingSelect = await screen.findByRole('combobox', {
      name: 'ساختمان محل تحویل',
    })

    await waitFor(() => {
      expect(buildingSelect).toHaveValue('7')
    })

    await user.selectOptions(buildingSelect, '8')

    expect(buildingSelect).toHaveValue('8')

    await user.click(
      screen.getByRole('button', { name: 'ثبت رزرو' }),
    )

    await waitFor(() => {
      expect(submittedBody).toEqual({
        reservations: [
          {
            menu: 101,
            building: 8,
            food_quantity: 1,
            sides: [],
            drinks: [],
          },
        ],
      })
    })

    expect(profilePatchCount).toBe(0)
  })

  it('uses the reservation building instead of the profile and omits unchanged building in PATCH', async () => {
    const user = userEvent.setup()
    let submittedBody: unknown = null

    const currentItem = {
      id: 501,
      building: 8,
      side_items: [],
      drink_items: [],
      building_number_snapshot: '08',
      side: null,
      side_name: null,
      drink: null,
      drink_name: null,
      food_price: 100_000,
      side_price: 0,
      drink_price: 0,
      food_quantity: 1,
      side_quantity: 0,
      drink_quantity: 0,
      is_current: true,
      is_cancelled: false,
      total_price: 100_000,
      datetime_created: '2026-11-10T08:00:00Z',
      datetime_modified: '2026-11-10T08:00:00Z',
    }

    const reservedMenu: WeeklyMenu = {
      ...menu,
      reservation: {
        id: 301,
        menu: menu.id,
        menu_date: menu.date,
        food_name: menu.food_name,
        status: 'res',
        current_item: currentItem,
        history: [currentItem],
        total_price: 100_000,
      },
    }

    server.use(
      http.get('*/api/v1/reservations/weekly', () =>
        HttpResponse.json([reservedMenu]),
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
          buildings: [
            { id: 7, number: '07' },
            { id: 8, number: '08' },
          ],
          departments: [],
        }),
      ),
      http.patch('*/api/v1/reservations/301', async ({ request }) => {
        submittedBody = await request.json()
        return HttpResponse.json(reservedMenu.reservation)
      }),
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await user.click(
      await screen.findByRole('button', { name: 'ویرایش / لغو' }),
    )

    const buildingSelect = await screen.findByRole('combobox', {
      name: 'ساختمان محل تحویل',
    })

    await waitFor(() => {
      expect(buildingSelect).toHaveValue('8')
    })

    await user.click(
      screen.getByRole('button', {
        name: 'افزایش تعداد غذا',
      }),
    )

    expect(
      screen.getByLabelText('تعداد غذای انتخاب‌شده'),
    ).toHaveTextContent('2')

    await user.click(
      screen.getByRole('button', { name: 'ذخیره' }),
    )

    await waitFor(() => {
      expect(submittedBody).toEqual({
        food_quantity: 2,
        sides: [],
        drinks: [],
      })
    })
  })

  it('requires a building when restoring a legacy cancelled reservation', async () => {
    const user = userEvent.setup()
    let submittedBody: unknown = null
    let patchCount = 0

    const historicalItem = {
      id: 601,
      building: null,
      side_items: [],
      drink_items: [],
      building_number_snapshot: null,
      side: null,
      side_name: null,
      drink: null,
      drink_name: null,
      food_price: 100_000,
      side_price: 0,
      drink_price: 0,
      food_quantity: 1,
      side_quantity: 0,
      drink_quantity: 0,
      is_current: true,
      is_cancelled: true,
      total_price: 0,
      datetime_created: '2026-11-10T08:00:00Z',
      datetime_modified: '2026-11-10T08:00:00Z',
    }

    const cancelledMenu: WeeklyMenu = {
      ...menu,
      reservation: {
        id: 401,
        menu: menu.id,
        menu_date: menu.date,
        food_name: menu.food_name,
        status: 'can',
        current_item: historicalItem,
        history: [historicalItem],
        total_price: 0,
      },
    }

    server.use(
      http.get('*/api/v1/reservations/weekly', () =>
        HttpResponse.json([cancelledMenu]),
      ),
      http.get('*/api/v1/sides', () => HttpResponse.json([])),
      http.get('*/api/v1/drinks', () => HttpResponse.json([])),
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
          buildings: [
            { id: 7, number: '07' },
            { id: 8, number: '08' },
          ],
          departments: [],
        }),
      ),
      http.patch('*/api/v1/reservations/401', async ({ request }) => {
        patchCount += 1
        submittedBody = await request.json()
        return HttpResponse.json(cancelledMenu.reservation)
      }),
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await user.click(
      await screen.findByRole('button', { name: 'رزرو مجدد' }),
    )

    const buildingSelect = await screen.findByRole('combobox', {
      name: 'ساختمان محل تحویل',
    })

    await waitFor(() => {
      expect(buildingSelect).toBeEnabled()
    })

    expect(buildingSelect).toHaveValue('')

    await user.click(
      screen.getByRole('button', { name: 'ثبت رزرو مجدد' }),
    )

    expect(patchCount).toBe(0)

    await user.selectOptions(buildingSelect, '8')

    await user.click(
      screen.getByRole('button', { name: 'ثبت رزرو مجدد' }),
    )

    await waitFor(() => {
      expect(patchCount).toBe(1)
      expect(submittedBody).toEqual({
        building: 8,
        food_quantity: 1,
        sides: [],
        drinks: [],
      })
    })
  })

  it('preserves an inactive historical building when editing another field', async () => {
    const user = userEvent.setup()
    let submittedBody: unknown = null

    const currentItem = {
      id: 701,
      building: 8,
      side_items: [],
      drink_items: [],
      building_number_snapshot: '08',
      side: null,
      side_name: null,
      drink: null,
      drink_name: null,
      food_price: 100_000,
      side_price: 0,
      drink_price: 0,
      food_quantity: 1,
      side_quantity: 0,
      drink_quantity: 0,
      is_current: true,
      is_cancelled: false,
      total_price: 100_000,
      datetime_created: '2026-11-10T08:00:00Z',
      datetime_modified: '2026-11-10T08:00:00Z',
    }

    const reservedMenu: WeeklyMenu = {
      ...menu,
      reservation: {
        id: 501,
        menu: menu.id,
        menu_date: menu.date,
        food_name: menu.food_name,
        status: 'res',
        current_item: currentItem,
        history: [currentItem],
        total_price: 100_000,
      },
    }

    server.use(
      http.get('*/api/v1/reservations/weekly', () =>
        HttpResponse.json([reservedMenu]),
      ),
      http.get('*/api/v1/sides', () => HttpResponse.json([])),
      http.get('*/api/v1/drinks', () => HttpResponse.json([])),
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
      http.patch('*/api/v1/reservations/501', async ({ request }) => {
        submittedBody = await request.json()
        return HttpResponse.json(reservedMenu.reservation)
      }),
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await user.click(
      await screen.findByRole('button', { name: 'ویرایش / لغو' }),
    )

    const buildingSelect = await screen.findByRole('combobox', {
      name: 'ساختمان محل تحویل',
    })

    await waitFor(() => {
      expect(buildingSelect).toBeEnabled()
    })

    expect(buildingSelect).toHaveValue('8')
    expect(
      screen.getByRole('option', {
        name: 'ساختمان 08 (ثبت‌شده)',
      }),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', {
        name: 'افزایش تعداد غذا',
      }),
    )

    expect(
      screen.getByLabelText('تعداد غذای انتخاب‌شده'),
    ).toHaveTextContent('2')

    await user.click(
      screen.getByRole('button', { name: 'ذخیره' }),
    )

    await waitFor(() => {
      expect(submittedBody).toEqual({
        food_quantity: 2,
        sides: [],
        drinks: [],
      })
    })
  })

  it('defaults selected side and drink quantities to one', async () => {
    const user = userEvent.setup()
    let submittedBody: unknown = null

    server.use(
      http.get('*/api/v1/reservations/weekly', () =>
        HttpResponse.json([menu]),
      ),
      http.get(
        '*/api/v1/reservations/monthly-pricing',
        ({ request }) => monthlyPricingResponse(
          request,
          [{ id: 11, price: 20000 }],
          [{ id: 21, price: 10000 }],
        ),
      ),
      http.get('*/api/v1/sides', () =>
        HttpResponse.json([{ id: 11, name: 'سالاد', price: 20000 }]),
      ),
      http.get('*/api/v1/drinks', () =>
        HttpResponse.json([{ id: 21, name: 'دوغ', price: 10000 }]),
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
      http.post('*/api/v1/reservations', async ({ request }) => {
        submittedBody = await request.json()
        return HttpResponse.json([], { status: 201 })
      }),
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await user.click(
      await screen.findByRole('button', { name: 'انتخاب غذا' }),
    )

    await user.click(
      screen.getByRole('tab', { name: /^پیش‌غذا/ }),
    )

    await user.click(
      await screen.findByRole('button', {
        name: 'افزودن پیش‌غذا (اختیاری) سالاد',
      }),
    )
    expect(
      screen.getByLabelText('تعداد پیش‌غذا (اختیاری) سالاد'),
    ).toHaveTextContent('1')

    await user.click(
      screen.getByRole('tab', {
        name: /^نوشیدنی/,
      }),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'افزودن نوشیدنی (اختیاری) دوغ',
      }),
    )

    expect(
      screen.getByLabelText('تعداد نوشیدنی (اختیاری) دوغ'),
    ).toHaveTextContent('1')

    // Switching tabs must not clear the selected drink.
    await user.click(
      screen.getByRole('tab', {
        name: /^پیش‌غذا/,
      }),
    )

    expect(
      screen.getByLabelText('تعداد پیش‌غذا (اختیاری) سالاد'),
    ).toHaveTextContent('1')

    await user.click(
      screen.getByRole('tab', {
        name: /^نوشیدنی/,
      }),
    )

    expect(
      screen.getByLabelText('تعداد نوشیدنی (اختیاری) دوغ'),
    ).toHaveTextContent('1')

    await user.click(
      screen.getByRole('button', { name: 'ثبت رزرو' }),
    )

    await waitFor(() => {
      expect(submittedBody).toEqual({
        reservations: [
          {
            menu: menu.id,
            building: 7,
            food_quantity: 1,
            sides: [{ side: 11, quantity: 1 }],
            drinks: [{ drink: 21, quantity: 1 }],
          },
        ],
      })
    })
  })
})


describe('Weekly reservation role-aware UI', () => {
  const viewer = { ...reservationEmployee, roles: ['Viewer'] }
  const dual = { ...reservationEmployee, roles: ['Employee', 'Viewer'] }

  function mockWeekly(weeklyMenu: WeeklyMenu) {
    server.use(
      http.get('*/api/v1/reservations/weekly', () => HttpResponse.json([weeklyMenu])),
      http.get('*/api/v1/sides', () => HttpResponse.json([])),
      http.get('*/api/v1/drinks', () => HttpResponse.json([])),
      http.get('*/api/v1/auth/profile', () => HttpResponse.json({
        personnel_number: '1001', building: 7, building_number: '07',
        department: null, department_number: null,
      })),
      http.get('*/api/v1/auth/profile-options', () => HttpResponse.json({
        buildings: [{ id: 7, number: '07' }], departments: [],
      })),
    )
  }

  it('shows a read-only menu instead of an expired deadline for Viewer', async () => {
    mockWeekly({ ...menu, can_reserve: false })
    renderWithQueryClient(<WeekPage user={viewer} />)

    expect(await screen.findByText(menu.food_name)).toBeInTheDocument()
    expect(screen.getByText('فقط مشاهده')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'انتخاب غذا' })).not.toBeInTheDocument()
    expect(screen.queryByText('مهلت تمام شده')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'رزرو نشده' })).not.toBeInTheDocument()
  })

  it('hides modification actions even if Viewer receives a stale reservable menu', async () => {
    mockWeekly(menu)
    renderWithQueryClient(<WeekPage user={viewer} />)

    expect(await screen.findByText('فقط مشاهده')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'انتخاب غذا' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('preserves active reservations for Viewer without edit or cancel controls', async () => {
    mockWeekly({
      ...menu,
      reservation: {
        id: 901, menu: menu.id, menu_date: menu.date, food_name: menu.food_name,
        status: 'res', current_item: null, history: [], total_price: 100_000,
      },
    })
    renderWithQueryClient(<WeekPage user={viewer} />)

    expect(await screen.findByText('رزرو شده')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'ویرایش / لغو' })).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'رزروهای من' }))
    expect(screen.getByText(menu.food_name)).toBeInTheDocument()
  })

  it('allows dual-role employees to reserve only when the backend allows it', async () => {
    mockWeekly(menu)
    const user = userEvent.setup()
    renderWithQueryClient(<WeekPage user={dual} />)
    expect(await screen.findByRole('button', { name: 'انتخاب غذا' })).toBeEnabled()

    mockWeekly({ ...menu, can_reserve: false })
    await user.click(screen.getByRole('button', { name: 'تازه‌سازی برنامه هفتگی' }))
    expect(await screen.findByRole('button', { name: 'مهلت تمام شده' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'انتخاب غذا' })).not.toBeInTheDocument()
  })

  it('discards an open reservation dialog when the session loses permission', async () => {
    mockWeekly(menu)
    const user = userEvent.setup()
    const view = renderWithQueryClient(<WeekPage user={dual} />)
    await user.click(await screen.findByRole('button', { name: 'انتخاب غذا' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()

    view.rerender(<WeekPage user={viewer} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await screen.findByText('فقط مشاهده')).toBeInTheDocument()

    view.rerender(<WeekPage user={dual} />)
    expect(await screen.findByRole('button', { name: 'انتخاب غذا' })).toBeEnabled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
