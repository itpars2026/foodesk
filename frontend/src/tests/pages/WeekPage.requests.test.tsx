import { useState } from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { WeeklyMenu } from '@/api/types'
import { server } from '@tests/support/server'
import { dateToIso, getWeekStart } from '@/utils/date'
import { renderWithQueryClient } from '@tests/support/queryClient'
import WeekPage from '@/pages/WeekPage'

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

    renderWithQueryClient(<WeekPage />)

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

    renderWithQueryClient(<WeekPage />)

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
        sides: 2,
        drinks: 2,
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

    renderWithQueryClient(<WeekPage />)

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

    renderWithQueryClient(<WeekPage />)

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

    renderWithQueryClient(<WeekPage />)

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
      http.get('*/api/v1/sides', () =>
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

          {showWeek ? <WeekPage /> : <div>Other page</div>}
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
        http.get('*/api/v1/sides', async () => {
          started = true

          await pending
          completed()

          return HttpResponse.json([])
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
