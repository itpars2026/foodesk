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

const date = dateToIso(getWeekStart(new Date()))

const categories = [
  { id: 1, name: 'غذای اول', slug: 'type-1', sort_order: 1, is_active: true },
  { id: 2, name: 'غذای دوم', slug: 'type-2', sort_order: 2, is_active: true },
  { id: 3, name: 'غذای سوم', slug: 'type-3', sort_order: 3, is_active: true },
]

function makeMenu(index: number): WeeklyMenu {
  const category = categories[index]

  return {
    id: 101 + index,
    category,
    date,
    food_name: `غذای آزمایشی ${index + 1}`,
    food_price: 100_000 + index * 50_000,
    pricing_status: 'ready',
    food_image: null,
    food_image_data: {
      url: '/static/images/defaults/default-food.webp',
      alt: `غذای آزمایشی ${index + 1}`,
    },
    reservation: null,
    can_reserve: true,
    is_holiday: false,
    holiday_description: null,
  }
}

function setup(weeklyMenus: WeeklyMenu[], onPost: (body: unknown) => void) {
  server.use(
    http.get(
      '*/api/v1/reservations/monthly-pricing',
      ({ request }) => monthlyPricingResponse(
        request,
        [{ id: 11, price: 20000 }],
        [{ id: 21, price: 10000 }],
      ),
    ),
    http.get('*/api/v1/reservations/weekly', () =>
      HttpResponse.json(weeklyMenus),
    ),
    http.get('*/api/v1/menu-categories', () =>
      HttpResponse.json(categories),
    ),
    http.get('*/api/v1/sides', () =>
      HttpResponse.json([
        { id: 11, name: 'سالاد', price: 20000 },
      ]),
    ),
    http.get('*/api/v1/drinks', () =>
      HttpResponse.json([
        { id: 21, name: 'دوغ', price: 10000 },
      ]),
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
      onPost(await request.json())
      return HttpResponse.json([], { status: 201 })
    }),
  )
}

describe('WeekPage multiple main food reservations', () => {

  it('excludes deselected food and its extras from the submitted order', async () => {
    const user = userEvent.setup()
    let submittedBody: unknown = null
    let postCount = 0

    setup([makeMenu(0), makeMenu(1)], body => {
      submittedBody = body
      postCount += 1
    })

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

    const secondFood = screen.getByRole('checkbox', {
      name: 'انتخاب غذای دوم: غذای آزمایشی 2',
    })

    await user.click(secondFood)

    await user.selectOptions(
      screen.getByRole('combobox', {
        name: /تنظیم اقلام برای غذا/,
      }),
      '102',
    )

    await user.click(
      screen.getByRole('tab', { name: /^پیش‌غذا/ }),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'افزودن پیش‌غذا (اختیاری) سالاد',
      }),
    )

    await user.click(
      screen.getByRole('tab', { name: /^نوشیدنی/ }),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'افزودن نوشیدنی (اختیاری) دوغ',
      }),
    )

    await user.click(
      screen.getByRole('tab', { name: 'غذا' }),
    )

    expect(secondFood).not.toBeInTheDocument()

    const currentSecondFood = screen.getByRole('checkbox', {
      name: 'انتخاب غذای دوم: غذای آزمایشی 2',
    })

    expect(currentSecondFood).toBeInTheDocument()
    expect(currentSecondFood).toBeChecked()

    await user.click(currentSecondFood)

    expect(currentSecondFood).not.toBeChecked()

    const total = (
      screen.getByText('جمع این انتخاب')
        .parentElement?.textContent ?? ''
    )
      .replace(/[۰-۹]/g, digit =>
        String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)),
      )
      .replace(/[٠-٩]/g, digit =>
        String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)),
      )
      .replace(/[^0-9]/g, '')

    expect(Number(total)).toBe(100000)

    await user.click(
      screen.getByRole('button', {
        name: 'ثبت رزرو',
      }),
    )

    await screen.findByRole('heading', {
      name: 'رزرو ثبت شد',
    })

    expect(postCount).toBe(1)

    expect(submittedBody).toEqual({
      reservations: [{
        menu: 101,
        building: 7,
        food_quantity: 1,
        sides: [],
        drinks: [],
      }],
    })

    console.info('DESELECTED_UI_DRAFT_EXCLUDED=SUCCESS')
  })

  it('blocks the whole batch when an extra on the second menu changes price', async () => {
    const user = userEvent.setup()
    let postCount = 0

    setup([makeMenu(0), makeMenu(1)], () => {
      postCount += 1
    })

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

    await user.click(
      screen.getByRole('checkbox', {
        name: 'انتخاب غذای دوم: غذای آزمایشی 2',
      }),
    )

    await user.selectOptions(
      screen.getByRole('combobox', {
        name: /تنظیم اقلام برای غذا/,
      }),
      '102',
    )

    await user.click(
      screen.getByRole('tab', {
        name: /^پیش‌غذا/,
      }),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'افزودن پیش‌غذا (اختیاری) سالاد',
      }),
    )

    // Switch to the first menu so the changed item
    // belongs to a non-active reservation draft.
    await user.selectOptions(
      screen.getByRole('combobox', {
        name: /تنظیم اقلام برای غذا/,
      }),
      '101',
    )

    let freshMonthlyRequests = 0

    server.use(
      http.get('*/api/v1/reservations/monthly-pricing', ({ request }) => {
        freshMonthlyRequests += 1

        return monthlyPricingResponse(
          request,
          [{ id: 11, price: 25000 }],
          [{ id: 21, price: 10000 }],
        )
      }),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'ثبت 2 غذا',
      }),
    )

    expect(
      await screen.findByText(
        'قیمت یا وضعیت اقلام تغییر کرده است. پنجره رزرو را ببندید و دوباره باز کنید.',
      ),
    ).toBeInTheDocument()

    expect(freshMonthlyRequests).toBeGreaterThan(0)
    expect(postCount).toBe(0)

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: 'بستن',
        }),
      ).toBeEnabled()
    })

    expect(
      screen.getByRole('button', {
        name: 'ثبت 2 غذا',
      }),
    ).toBeDisabled()

    console.info('SECOND_MENU_PRICE_CHANGE_BLOCKED=SUCCESS')
  })



  it('submits independent food quantities without duplicating extras', async () => {
    const user = userEvent.setup()
    let submittedBody: unknown = null
    let postCount = 0

    setup([makeMenu(0), makeMenu(1)], body => {
      submittedBody = body
      postCount += 1
    })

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

    await user.click(
      screen.getByRole('checkbox', {
        name: 'انتخاب غذای دوم: غذای آزمایشی 2',
      }),
    )

    const selector = screen.getByRole('combobox', {
      name: /تنظیم اقلام برای غذا/,
    })

    await user.selectOptions(selector, '101')

    await user.click(
      screen.getByRole('button', {
        name: 'افزایش تعداد غذا',
      }),
    )

    expect(
      screen.getByLabelText('تعداد غذای انتخاب‌شده'),
    ).toHaveTextContent('2')

    await user.selectOptions(selector, '102')

    expect(
      screen.getByLabelText('تعداد غذای انتخاب‌شده'),
    ).toHaveTextContent('1')

    await user.selectOptions(selector, '101')

    await user.click(
      screen.getByRole('tab', { name: /^پیش‌غذا/ }),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'افزودن پیش‌غذا (اختیاری) سالاد',
      }),
    )

    for (let index = 0; index < 2; index++) {
      await user.click(
        screen.getByRole('button', {
          name: 'افزایش تعداد پیش‌غذا (اختیاری) سالاد',
        }),
      )
    }

    expect(
      screen.getByLabelText('تعداد پیش‌غذا (اختیاری) سالاد'),
    ).toHaveTextContent('3')

    await user.selectOptions(selector, '102')

    expect(
      screen.getByRole('button', {
        name: 'افزودن پیش‌غذا (اختیاری) سالاد',
      }),
    ).toBeEnabled()

    await user.click(
      screen.getByRole('tab', { name: /^نوشیدنی/ }),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'افزودن نوشیدنی (اختیاری) دوغ',
      }),
    )

    const totalLabel = screen.getByText('جمع این انتخاب')
    const totalRow = totalLabel.parentElement

    expect(totalRow).not.toBeNull()

    const displayedTotal = (totalRow?.textContent ?? '')
      .replace(/[۰-۹]/g, digit =>
        String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)),
      )
      .replace(/[٠-٩]/g, digit =>
        String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)),
      )
      .replace(/[^0-9]/g, '')

    expect(Number(displayedTotal)).toBe(420000)

    console.info('INDEPENDENT_DISPLAY_TOTAL=SUCCESS')

    await user.click(
      screen.getByRole('button', {
        name: 'ثبت 2 غذا',
      }),
    )

    await screen.findByRole('heading', {
      name: 'رزرو ثبت شد',
    })

    expect(postCount).toBe(1)

    expect(submittedBody).toEqual({
      reservations: [
        {
          menu: 101,
          building: 7,
          food_quantity: 2,
          sides: [{ side: 11, quantity: 3 }],
          drinks: [],
        },
        {
          menu: 102,
          building: 7,
          food_quantity: 1,
          sides: [],
          drinks: [{ drink: 21, quantity: 1 }],
        },
      ],
    })

    console.info('INDEPENDENT_REAL_UI_PAYLOAD=SUCCESS')
  })


  it.each([2, 3])(
    'submits %i selected foods in one batch request',
    async (count) => {
      const user = userEvent.setup()
      let submittedBody: unknown = null
      let postCount = 0

      setup(
        Array.from({ length: count }, (_, index) => makeMenu(index)),
        (body) => {
          submittedBody = body
          postCount += 1
        },
      )

      renderWithQueryClient(<WeekPage user={reservationEmployee} />)

      await user.click(
        await screen.findByRole('button', { name: 'انتخاب غذا' }),
      )

      await waitFor(() => {
        expect(
          screen.getByRole('combobox', {
            name: 'ساختمان محل تحویل',
          }),
        ).toHaveValue('7')
      })

      for (let index = 0; index < count; index++) {
        const checkbox = screen.getByRole('checkbox', {
          name: `انتخاب غذای ${[
            'اول',
            'دوم',
            'سوم',
          ][index]}: غذای آزمایشی ${index + 1}`,
        })

        expect(checkbox).toBeEnabled()

        if (index > 0) {
          await user.click(checkbox)
        }

        expect(checkbox).toBeChecked()
      }

      await user.click(
        screen.getByRole('button', {
          name: `ثبت ${count} غذا`,
        }),
      )

      await waitFor(() => {
        expect(postCount).toBe(1)
      })

      expect(submittedBody).toEqual({
        reservations: Array.from(
          { length: count },
          (_, index) => ({
            menu: 101 + index,
            building: 7,
            food_quantity: 1,
            sides: [],
            drinks: [],
          }),
        ),
      })
    },
  )

  it('does not submit an already reserved food again', async () => {
    const user = userEvent.setup()
    let submittedBody: unknown = null
    let postCount = 0

    const alreadyReserved: WeeklyMenu = {
      ...makeMenu(2),
      reservation: {
        id: 900,
        status: 'res',
        current_item: null,
      } as WeeklyMenu['reservation'],
    }

    setup(
      [makeMenu(0), makeMenu(1), alreadyReserved],
      (body) => {
        submittedBody = body
        postCount += 1
      },
    )

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await user.click(
      await screen.findByRole('button', { name: 'انتخاب غذا' }),
    )

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', {
          name: 'ساختمان محل تحویل',
        }),
      ).toHaveValue('7')
    })

    const reservedCheckbox = screen.getByRole('checkbox', {
      name: 'انتخاب غذای سوم: غذای آزمایشی 3',
    })

    expect(reservedCheckbox).toBeChecked()
    expect(reservedCheckbox).toBeDisabled()

    await user.click(
      screen.getByRole('checkbox', {
        name: 'انتخاب غذای دوم: غذای آزمایشی 2',
      }),
    )

    await user.click(
      screen.getByRole('button', { name: 'ثبت 2 غذا' }),
    )

    await waitFor(() => {
      expect(postCount).toBe(1)
    })

    expect(submittedBody).toEqual({
      reservations: [
        {
          menu: 101,
          building: 7,
          food_quantity: 1,
          sides: [],
          drinks: [],
        },
        {
          menu: 102,
          building: 7,
          food_quantity: 1,
          sides: [],
          drinks: [],
        },
      ],
    })
  })
})
