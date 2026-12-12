import { useState } from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import type { WeeklyMenu } from '@/api/types'
import { server } from '@tests/support/server'
import { monthlyPricingResponse } from '@tests/support/handlers'
import { dateToIso, getWeekStart } from '@/utils/date'
import { renderWithQueryClient } from '@tests/support/queryClient'
import WeekPage from '@/pages/WeekPage'
import { reservationEmployee } from '@tests/support/users'
import { formatMoney } from '@/utils/format'

function setupRequests(
  pricing = { foodPrice: 100000 },
) {
  const counts = {
    weekly: 0,
    holidays: 0,
    sides: 0,
    drinks: 0,
    categories: 0,
    profile: 0,
    profileOptions: 0,
    create: 0,
  }

  server.use(
    http.get('*/api/v1/reservations/weekly', ({ request }) => {
      counts.weekly += 1

      const date =
        new URL(request.url).searchParams.get('start') ??
        dateToIso(getWeekStart(new Date()))

      const menu: WeeklyMenu = {
        id: 101,
        date,
        category: {
          id: 1,
          name: 'ایرانی',
          slug: 'iranian',
          sort_order: 1,
          is_active: true,
        },
        food_name: `غذای آزمایشی ${date}`,
        food_price: pricing.foodPrice,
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

      return HttpResponse.json([menu])
    }),

    http.get('*/api/v1/reservations/weekly-holidays', () => {
      counts.holidays += 1
      return HttpResponse.json([])
    }),

    http.get('*/api/v1/sides', () => {
      counts.sides += 1
      return HttpResponse.json([])
    }),

    http.get('*/api/v1/drinks', () => {
      counts.drinks += 1
      return HttpResponse.json([])
    }),

    http.get('*/api/v1/menu-categories', () => {
      counts.categories += 1

      return HttpResponse.json([
        {
          id: 1,
          name: 'ایرانی',
          slug: 'iranian',
          sort_order: 1,
          is_active: true,
        },
      ])
    }),

    http.get('*/api/v1/auth/profile', () => {
      counts.profile += 1

      return HttpResponse.json({
        personnel_number: '1001',
        building: 7,
        building_number: '07',
        department: null,
        department_number: null,
      })
    }),

    http.get('*/api/v1/auth/profile-options', () => {
      counts.profileOptions += 1

      return HttpResponse.json({
        buildings: [{ id: 7, number: '07' }],
        departments: [],
      })
    }),

    http.post('*/api/v1/reservations', () => {
      counts.create += 1
      return HttpResponse.json([], { status: 201 })
    }),
  )

  return counts
}

describe('Weekly reservation HTTP request efficiency', () => {
  it('measures requests across five different weeks', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await screen.findByRole('button', {
      name: 'انتخاب غذا',
    })

    for (let week = 2; week <= 5; week++) {
      await user.click(
        screen.getByRole('button', {
          name: 'هفتهٔ بعد',
        }),
      )

      await waitFor(() => {
        expect(counts.weekly).toBe(week)
      })

      await screen.findByRole('button', {
        name: 'انتخاب غذا',
      })
    }

    expect(counts).toMatchObject({
      weekly: 5,
      holidays: 5,
      sides: 1,
      drinks: 1,
      categories: 1,
    })

    console.info(
      'OPTIMIZED_FIVE_WEEKS=' + JSON.stringify(counts),
    )
  })

  it('measures refresh requests after a successful reservation', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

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
      screen.getByRole('button', {
        name: 'ثبت رزرو',
      }),
    )

    await screen.findByRole('heading', {
      name: 'رزرو ثبت شد',
    })

    await waitFor(() => {
      expect(counts).toMatchObject({
        weekly: 3,
        holidays: 2,
        sides: 1,
        drinks: 1,
        categories: 1,
        profile: 1,
        profileOptions: 1,
        create: 1,
      })
    })

    console.info(
      'OPTIMIZED_RESERVATION=' + JSON.stringify(counts),
    )
  })

  it('measures requests after a manual refresh', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

    renderWithQueryClient(<WeekPage user={reservationEmployee} />)

    await screen.findByRole('button', {
      name: 'انتخاب غذا',
    })

    await user.click(
      screen.getByRole('button', {
        name: 'تازه‌سازی برنامه هفتگی',
      }),
    )

    await screen.findByRole('button', {
      name: 'انتخاب غذا',
    })

    expect(counts).toMatchObject({
      weekly: 2,
      holidays: 2,
      sides: 2,
      drinks: 2,
      categories: 2,
    })

    console.info(
      'OPTIMIZED_MANUAL_REFRESH=' + JSON.stringify(counts),
    )
  })
})

describe('Reservation price preflight', () => {
  it('blocks submission when the food price changes', async () => {
    const user = userEvent.setup()
    const pricing = { foodPrice: 100000 }
    const counts = setupRequests(pricing)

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

    pricing.foodPrice = 150000

    await user.click(
      screen.getByRole('button', {
        name: 'ثبت رزرو',
      }),
    )

    expect(
      await screen.findByText(
        'قیمت یا وضعیت اقلام تغییر کرده است. پنجره رزرو را ببندید و دوباره باز کنید.',
      ),
    ).toBeInTheDocument()

    expect(counts.create).toBe(0)

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /^بستن$/,
        }),
      ).toBeEnabled()
    })

    expect(
      screen.getByRole('button', {
        name: 'ثبت رزرو',
      }),
    ).toBeDisabled()

    await user.click(
      screen.getByRole('button', {
        name: /^بستن$/,
      }),
    )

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
      screen.getByRole('button', {
        name: 'ثبت رزرو',
      }),
    )

    expect(
      await screen.findByRole('heading', {
        name: 'رزرو ثبت شد',
      }),
    ).toBeInTheDocument()

    expect(counts.create).toBe(1)
  })

  it('does not submit when fresh prices cannot be loaded', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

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

    server.use(
      http.get('*/api/v1/reservations/monthly-pricing', () =>
        HttpResponse.json(
          { detail: 'دریافت قیمت ناموفق بود.' },
          { status: 503 },
        ),
      ),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'ثبت رزرو',
      }),
    )

    expect(
      await screen.findByText('دریافت قیمت ناموفق بود.'),
    ).toBeInTheDocument()

    expect(counts.create).toBe(0)

    expect(
      screen.getByRole('dialog'),
    ).toBeInTheDocument()
  })
})

describe('Reservation preflight lifecycle safety', () => {
  it('does not submit after leaving the page during price validation', async () => {
    const user = userEvent.setup()
    const counts = setupRequests()

    let release!: () => void
    let completed!: () => void
    let started = false

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    const finished = new Promise<void>((resolve) => {
      completed = resolve
    })

    function NavigationProbe() {
      const [showWeek, setShowWeek] = useState(true)

      return (
        <>
          <button
            type="button"
            onClick={() => setShowWeek(false)}
          >
            Leave week page
          </button>

          {showWeek ? <WeekPage user={reservationEmployee} /> : <div>Other page</div>}
        </>
      )
    }

    const view = renderWithQueryClient(<NavigationProbe />)

    try {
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

      server.use(
        http.get('*/api/v1/reservations/monthly-pricing', async ({ request }) => {
          started = true

          await pending
          completed()

          return monthlyPricingResponse(request)
        }),
      )

      await user.click(
        screen.getByRole('button', {
          name: 'ثبت رزرو',
        }),
      )

      await waitFor(() => {
        expect(started).toBe(true)
      })

      expect(counts.create).toBe(0)

      await user.click(
        screen.getByRole('button', {
          name: 'Leave week page',
        }),
      )

      expect(
        screen.getByText('Other page'),
      ).toBeInTheDocument()

      expect(
        view.mutationScope.isActive(),
      ).toBe(true)

      release()
      await finished

      await new Promise((resolve) => {
        setTimeout(resolve, 100)
      })

      expect(counts.create).toBe(0)

      expect(
        screen.queryByRole('dialog'),
      ).not.toBeInTheDocument()

      expect(
        view.mutationScope.isActive(),
      ).toBe(true)
    } finally {
      release()
      view.unmount()
    }
  })
})


describe('Monthly pricing HTTP integration', () => {
  it('isolates two pricing months within a single week', async () => {
    vi.setSystemTime(new Date('2026-12-19T12:00:00'))

    const user = userEvent.setup()
    const counts = setupRequests()

    const monthlyRequests: string[] = []
    const submitted: unknown[] = []

    function makeMenu(id: number, date: string): WeeklyMenu {
      return {
        id,
        date,
        category: {
          id: 1,
          name: 'غذای اول',
          slug: 'type-1',
          sort_order: 1,
          is_active: true,
        },
        food_name: `Meal ${id}`,
        food_price: 100000,
        pricing_status: 'ready',
        food_image: null,
        food_image_data: {
          url: '/food.webp',
          alt: `Meal ${id}`,
        },
        reservation: null,
        can_reserve: true,
        is_holiday: false,
        holiday_description: null,
      }
    }

    server.use(
      http.get('*/api/v1/reservations/weekly', ({ request }) => {
        expect(
          new URL(request.url).searchParams.get('start'),
        ).toBe('2026-12-19')

        return HttpResponse.json([
          makeMenu(101, '2026-12-21'),
          makeMenu(102, '2026-12-22'),
        ])
      }),

      http.get('*/api/v1/menu-categories', () =>
        HttpResponse.json([
          {
            id: 1,
            name: 'غذای اول',
            slug: 'type-1',
            sort_order: 1,
            is_active: true,
          },
        ]),
      ),

      http.get('*/api/v1/sides', () => {
        counts.sides += 1

        return HttpResponse.json([
          {
            id: 11,
            name: 'سالاد',
            price: 999999,
            image: null,
            image_data: {
              url: '/salad.webp',
              alt: 'سالاد',
            },
          },
        ])
      }),

      http.get(
        '*/api/v1/reservations/monthly-pricing',
        ({ request }) => {
          const params = new URL(request.url).searchParams
          const year = params.get('year')
          const month = params.get('month')

          monthlyRequests.push(`${year}/${month}`)

          expect(year).toBe('1405')
          expect(['9', '10']).toContain(month)

          return monthlyPricingResponse(
            request,
            [{
              id: 11,
              price: month === '9' ? 20000 : 25000,
            }],
          )
        },
      ),

      http.post('*/api/v1/reservations', async ({ request }) => {
        submitted.push(await request.json())

        return HttpResponse.json([], { status: 201 })
      }),
    )

    try {
      renderWithQueryClient(<WeekPage user={reservationEmployee} />)

      const firstMeal = await screen.findByText('Meal 101')

      expect([...monthlyRequests].sort()).toEqual([
        '1405/10',
        '1405/9',
      ])

      const firstRow = firstMeal.closest('article')

      expect(firstRow).not.toBeNull()

      await user.click(
        within(firstRow!).getByRole('button', {
          name: 'انتخاب غذا',
        }),
      )

      await user.click(
        screen.getByRole('tab', { name: /^پیش‌غذا/ }),
      )

      await user.click(
        screen.getByRole('button', {
          name: 'افزودن پیش‌غذا (اختیاری) سالاد',
        }),
      )

      expect(
        screen.getByText('جمع این انتخاب').parentElement,
      ).toHaveTextContent(formatMoney(120000))

      await user.click(
        screen.getByRole('button', { name: 'بستن' }),
      )

      const secondRow =
        screen.getByText('Meal 102').closest('article')

      expect(secondRow).not.toBeNull()

      await user.click(
        within(secondRow!).getByRole('button', {
          name: 'انتخاب غذا',
        }),
      )

      await user.click(
        screen.getByRole('tab', { name: /^پیش‌غذا/ }),
      )

      await user.click(
        screen.getByRole('button', {
          name: 'افزودن پیش‌غذا (اختیاری) سالاد',
        }),
      )

      expect(
        screen.getByText('جمع این انتخاب').parentElement,
      ).toHaveTextContent(formatMoney(125000))

      expect(monthlyRequests).toHaveLength(2)

      await waitFor(() => {
        expect(
          screen.getByRole('combobox', {
            name: 'ساختمان محل تحویل',
          }),
        ).toHaveValue('7')
      })

      await user.click(
        screen.getByRole('button', { name: 'ثبت رزرو' }),
      )

      await screen.findByRole('heading', {
        name: 'رزرو ثبت شد',
      })

      expect(monthlyRequests).toHaveLength(3)
      expect(monthlyRequests[2]).toBe('1405/10')
      expect(counts.sides).toBe(1)

      expect(submitted).toEqual([{
        reservations: [{
          menu: 102,
          building: 7,
          food_quantity: 1,
          sides: [{ side: 11, quantity: 1 }],
          drinks: [],
        }],
      }])

      console.info('CROSS_MONTH_UI_PRICING=SUCCESS')
      console.info('BASE_CATALOG_PRICE_IGNORED=SUCCESS')
      console.info('MONTHLY_REQUEST_DEDUPLICATION=SUCCESS')
      console.info('SELECTED_MONTH_PREFLIGHT=SUCCESS')
    } finally {
      vi.useRealTimers()
    }
  })
})
