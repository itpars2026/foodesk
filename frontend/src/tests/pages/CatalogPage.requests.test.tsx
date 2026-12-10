import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import CatalogPage from '@/pages/CatalogPage'
import type { User } from '@/api/types'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

const base = '*/api/v1'

const manager: User = {
  id: 1,
  username: '1001',
  first_name: 'Test',
  last_name: 'Manager',
  is_active: true,
  is_superuser: false,
  must_change_password: false,
  roles: ['FoodOperator'],
  permissions: [
    'food.add_food',
    'food.change_food',
    'food.add_side',
    'food.change_side',
    'food.add_drink',
    'food.change_drink',
    'food.add_menu',
  ],
}

const food = {
  id: 1,
  name: 'غذای آزمایشی',
  price: 100000,
  container_price: 10000,
  total_price: 110000,
  image: null,
  image_data: {
    url: '/static/images/defaults/default-food.webp',
    alt: 'تصویر غذا',
  },
}

const side = {
  id: 10,
  name: 'پیش‌غذای آزمایشی',
  price: 15000,
  image: null,
  image_data: {
    url: '/static/images/defaults/default-side.webp',
    alt: 'تصویر پیش‌غذا',
  },
}

const drink = {
  ...side,
  id: 20,
  name: 'نوشیدنی آزمایشی',
}

function setupCatalog() {
  const requests = {
    foods: 0,
    sides: 0,
    drinks: 0,
    categories: 0,
    create: 0,
    update: 0,
    menu: 0,
  }

  let foods = [{ ...food }]
  const sides = [{ ...side }]
  const drinks = [{ ...drink }]

  server.use(
    http.get(`${base}/foods`, () => {
      requests.foods += 1
      return HttpResponse.json(foods)
    }),

    http.get(`${base}/sides`, () => {
      requests.sides += 1
      return HttpResponse.json(sides)
    }),

    http.get(`${base}/drinks`, () => {
      requests.drinks += 1
      return HttpResponse.json(drinks)
    }),

    http.get(`${base}/menu-categories`, () => {
      requests.categories += 1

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

    http.post(`${base}/sides`, async ({ request }) => {
      requests.create += 1

      const payload = await request.json() as {
        name: string
        price: number
      }

      const created = {
        ...side,
        ...payload,
        id: 100 + requests.create,
      }

      sides.push(created)

      return HttpResponse.json(
        created,
        { status: 201 },
      )
    }),

    http.patch(`${base}/foods/1`, async ({ request }) => {
      requests.update += 1

      const payload = await request.json() as {
        name: string
        price: number
        container_price: number
      }

      foods = [{
        ...food,
        ...payload,
        total_price:
          payload.price + payload.container_price,
      }]

      return HttpResponse.json(foods[0])
    }),

    http.post(`${base}/menus`, () => {
      requests.menu += 1
      return HttpResponse.json(
        { id: 50 },
        { status: 201 },
      )
    }),
  )

  return requests
}

async function openCatalog(
  overrides: Partial<User> = {},
) {
  const requests = setupCatalog()
  const user = userEvent.setup()

  const view = renderWithQueryClient(
    <CatalogPage user={{ ...manager, ...overrides }} />,
  )

  await screen.findByText('منو موجود')

  return { requests, user, ...view }
}

async function openSideForm(
  user: ReturnType<typeof userEvent.setup>,
) {
  await user.click(
    screen.getByText('افزودن', {
      selector: 'summary',
    }),
  )

  await user.click(
    screen.getByText('افزودن گزینهٔ جانبی', {
      selector: 'summary',
    }),
  )
}

async function createSide(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.type(
    screen.getByLabelText('نام', { exact: true }),
    name,
  )

  await user.type(
    screen.getByLabelText('قیمت (تومان)', {
      exact: true,
    }),
    '25000',
  )

  await user.click(
    screen.getByRole('button', {
      name: 'افزودن گزینه',
    }),
  )

  await screen.findByText('پیش‌غذا اضافه شد.')
  await screen.findByText('منو موجود')

  await waitFor(() => {
    expect(
      screen.getByLabelText('نام', { exact: true }),
    ).toHaveValue('')
  })
}

describe('Catalog HTTP request efficiency', () => {
  it('measures initial catalog loading', async () => {
    const { requests } = await openCatalog()

    expect(requests).toEqual({
      foods: 1,
      sides: 1,
      drinks: 1,
      categories: 1,
      create: 0,
      update: 0,
      menu: 0,
    })

    console.info(
      'OPTIMIZED_CATALOG_INITIAL=' +
      JSON.stringify(requests),
    )
  })

  it('measures manual catalog refresh', async () => {
    const { requests, user } = await openCatalog()

    await user.click(
      screen.getByRole('button', {
        name: 'تازه‌سازی کاتالوگ',
      }),
    )

    await screen.findByText('منو موجود')

    await waitFor(() => {
      expect(requests).toEqual({
        foods: 2,
        sides: 2,
        drinks: 2,
        categories: 2,
        create: 0,
        update: 0,
        menu: 0,
      })
    })

    console.info(
      'OPTIMIZED_CATALOG_MANUAL_REFRESH=' +
      JSON.stringify(requests),
    )
  })

  it('measures creating one side', async () => {
    const { requests, user } = await openCatalog({
      permissions: ['food.add_side'],
    })

    await openSideForm(user)
    await createSide(user, 'پیش‌غذای جدید')

    await waitFor(() => {
      expect(requests).toEqual({
        foods: 1,
        sides: 2,
        drinks: 1,
        categories: 1,
        create: 1,
        update: 0,
        menu: 0,
      })
    })

    console.info(
      'OPTIMIZED_CATALOG_CREATE_SIDE=' +
      JSON.stringify(requests),
    )
  })

  it('measures editing one food', async () => {
    const scroll = vi.spyOn(
      window,
      'scrollTo',
    ).mockImplementation(() => {})

    try {
      const { requests, user } = await openCatalog({
        permissions: ['food.change_food'],
      })

      await user.click(
        screen.getByText('فهرست منو', {
          selector: 'summary',
        }),
      )

      await user.click(
        screen.getByText('غذاها (1)'),
      )

      await user.click(
        screen.getByRole('button', {
          name: 'ویرایش',
        }),
      )

      const input = screen.getByLabelText(
        'قیمت (تومان)',
      )

      await user.clear(input)
      await user.type(input, '125000')

      await user.click(
        screen.getByRole('button', {
          name: 'ذخیره تغییرات',
        }),
      )

      await screen.findByText(
        /با موفقیت تغییر کرد/,
      )

      await waitFor(() => {
        expect(requests).toEqual({
          foods: 2,
          sides: 1,
          drinks: 1,
          categories: 1,
          create: 0,
          update: 1,
          menu: 0,
        })
      })

      console.info(
        'OPTIMIZED_CATALOG_UPDATE_FOOD=' +
        JSON.stringify(requests),
      )
    } finally {
      scroll.mockRestore()
    }
  })

  it('measures five sequential side creations', async () => {
    const { requests, user } = await openCatalog({
      permissions: ['food.add_side'],
    })

    for (let index = 1; index <= 5; index += 1) {
      // Keep the existing form open between mutations.
      const management = screen.getByText(
        'افزودن',
        { selector: 'summary' },
      ).closest('details')

      if (!management?.open) {
        await user.click(
          screen.getByText('افزودن', {
            selector: 'summary',
          }),
        )
      }

      const sideForm = screen.getByText(
        'افزودن گزینهٔ جانبی',
        { selector: 'summary' },
      ).closest('details')

      if (!sideForm?.open) {
        await user.click(
          screen.getByText('افزودن گزینهٔ جانبی', {
            selector: 'summary',
          }),
        )
      }

      await createSide(user, `گزینه ${index}`)

      await waitFor(() => {
        expect(requests.create).toBe(index)
        expect(requests.sides).toBe(index + 1)
      })
    }

    expect(requests).toEqual({
      foods: 1,
      sides: 6,
      drinks: 1,
      categories: 1,
      create: 5,
      update: 0,
      menu: 0,
    })

    console.info(
      'OPTIMIZED_CATALOG_FIVE_CREATES=' +
      JSON.stringify(requests),
    )
  })
})

describe('Catalog menu creation integration', () => {
  it('creates a menu and invalidates cached weekly menus', async () => {
    const { requests, user, queryClient } =
      await openCatalog({
        permissions: ['food.add_menu'],
      })

    const weeklyKey = [
      'private',
      'reservations',
      'weekly',
      '2026-12-12',
    ] as const

    queryClient.setQueryDefaults(
      weeklyKey,
      { gcTime: Infinity },
    )

    queryClient.setQueryData(weeklyKey, [])

    await user.click(
      screen.getByText('افزودن', {
        selector: 'summary',
      }),
    )

    await user.click(
      screen.getByText('ثبت منوی روز', {
        selector: 'summary',
      }),
    )

    await user.click(
      screen.getByRole('button', {
        name: /^ثبت منو$/,
      }),
    )

    await screen.findByText('منوی این روز ثبت شد.')

    expect(requests).toEqual({
      foods: 1,
      sides: 1,
      drinks: 1,
      categories: 1,
      create: 0,
      update: 0,
      menu: 1,
    })

    expect(
      queryClient.getQueryState(weeklyKey)?.isInvalidated,
    ).toBe(true)

    console.info(
      'OPTIMIZED_CATALOG_CREATE_MENU=' +
      JSON.stringify(requests),
    )
  })
})

describe('Catalog mutation safety', () => {
  it('blocks duplicate submissions while creation is pending', async () => {
    const { user, queryClient } = await openCatalog({
      permissions: ['food.add_side'],
    })

    let calls = 0
    let release!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.post(`${base}/sides`, async () => {
        calls += 1
        await pending

        return HttpResponse.json(
          { ...side, id: 101 },
          { status: 201 },
        )
      }),
    )

    try {
      await openSideForm(user)

      await user.type(
        screen.getByLabelText('نام', { exact: true }),
        'گزینه جدید',
      )

      await user.type(
        screen.getByLabelText('قیمت (تومان)', {
          exact: true,
        }),
        '25000',
      )

      const button = screen.getByRole('button', {
        name: 'افزودن گزینه',
      })

      const form = button.closest('form')

      expect(form).not.toBeNull()

      await act(async () => {
        fireEvent.submit(form!)
        fireEvent.submit(form!)
        fireEvent.submit(form!)
      })

      await waitFor(() => {
        expect(calls).toBe(1)
      })

      expect(
        screen.getByLabelText('نام', { exact: true }),
      ).toBeDisabled()

      expect(
        queryClient.isMutating(),
      ).toBe(1)

      release()

      await screen.findByText('پیش‌غذا اضافه شد.')

      await waitFor(() => {
        expect(queryClient.isMutating()).toBe(0)
      })

      expect(calls).toBe(1)

      console.info(
        'CATALOG_DUPLICATE_SUBMISSION_BLOCKED=SUCCESS',
      )
    } finally {
      release()
    }
  })

  it('preserves form values when creation fails', async () => {
    const { user } = await openCatalog({
      permissions: ['food.add_side'],
    })

    let calls = 0

    server.use(
      http.post(`${base}/sides`, () => {
        calls += 1

        return HttpResponse.json(
          { detail: 'ثبت محصول ناموفق بود' },
          { status: 503 },
        )
      }),
    )

    await openSideForm(user)

    const nameInput = screen.getByLabelText(
      'نام',
      { exact: true },
    )

    const priceInput = screen.getByLabelText(
      'قیمت (تومان)',
      { exact: true },
    )

    await user.type(nameInput, 'گزینه آزمایشی')
    await user.type(priceInput, '25000')

    await user.click(
      screen.getByRole('button', {
        name: 'افزودن گزینه',
      }),
    )

    await screen.findByText('ثبت محصول ناموفق بود')

    expect(nameInput).toHaveValue('گزینه آزمایشی')
    expect(priceInput).toHaveValue(25000)

    expect(nameInput).toBeEnabled()
    expect(priceInput).toBeEnabled()

    expect(
      screen.queryByText('پیش‌غذا اضافه شد.'),
    ).not.toBeInTheDocument()

    expect(calls).toBe(1)
  })

  it('reports successful creation separately from a failed refresh', async () => {
    const { user, requests } = await openCatalog({
      permissions: ['food.add_side'],
    })

    server.use(
      http.get(`${base}/sides`, () =>
        HttpResponse.json(
          { detail: 'دریافت فهرست ناموفق بود' },
          { status: 503 },
        ),
      ),
    )

    await openSideForm(user)

    await user.type(
      screen.getByLabelText('نام', { exact: true }),
      'گزینه ثبت شده',
    )

    await user.type(
      screen.getByLabelText('قیمت (تومان)', {
        exact: true,
      }),
      '25000',
    )

    await user.click(
      screen.getByRole('button', {
        name: 'افزودن گزینه',
      }),
    )

    await screen.findByText('پیش‌غذا اضافه شد.')

    await screen.findByText(
      /عملیات انجام شد، اما تازه‌سازی کاتالوگ ناموفق بود/,
    )

    expect(requests.create).toBe(1)

    expect(
      screen.getByLabelText('نام', { exact: true }),
    ).toHaveValue('')

    expect(
      screen.getByText('منو موجود'),
    ).toBeInTheDocument()
  })

  it('preserves open forms during manual refresh', async () => {
    const { user, requests } = await openCatalog({
      permissions: ['food.add_side'],
    })

    await openSideForm(user)

    await user.type(
      screen.getByLabelText('نام', { exact: true }),
      'فرم تکمیل نشده',
    )

    await user.click(
      screen.getByRole('button', {
        name: 'تازه‌سازی کاتالوگ',
      }),
    )

    await waitFor(() => {
      expect(requests.sides).toBe(2)

      expect(
        screen.getByRole('button', {
          name: 'تازه‌سازی کاتالوگ',
        }),
      ).toBeEnabled()
    })

    const management = screen.getByText(
      'افزودن',
      { selector: 'summary' },
    ).closest('details')

    const sideForm = screen.getByText(
      'افزودن گزینهٔ جانبی',
      { selector: 'summary' },
    ).closest('details')

    expect(management?.open).toBe(true)
    expect(sideForm?.open).toBe(true)

    expect(
      screen.getByLabelText('نام', { exact: true }),
    ).toHaveValue('فرم تکمیل نشده')
  })

  it('blocks creation while an inventory update is pending', async () => {
    const { user, requests } = await openCatalog({
      permissions: [
        'food.add_side',
        'food.change_food',
      ],
    })

    const scroll = vi.spyOn(
      window,
      'scrollTo',
    ).mockImplementation(() => {})

    let release!: () => void
    let updateCalls = 0

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.patch(`${base}/foods/1`, async () => {
        updateCalls += 1

        await pending

        return HttpResponse.json(food)
      }),
    )

    try {
      await openSideForm(user)

      await user.type(
        screen.getByLabelText('نام', { exact: true }),
        'گزینه همزمان',
      )

      await user.type(
        screen.getByLabelText('قیمت (تومان)', {
          exact: true,
        }),
        '25000',
      )

      const createForm = screen.getByRole('button', {
        name: 'افزودن گزینه',
      }).closest('form')

      expect(createForm).not.toBeNull()

      await user.click(
        screen.getByText('فهرست منو', {
          selector: 'summary',
        }),
      )

      await user.click(screen.getByText('غذاها (1)'))

      await user.click(
        screen.getByRole('button', { name: 'ویرایش' }),
      )

      await user.click(
        screen.getByRole('button', {
          name: 'ذخیره تغییرات',
        }),
      )

      await waitFor(() => {
        expect(updateCalls).toBe(1)
      })

      await act(async () => {
        fireEvent.submit(createForm!)
      })

      expect(requests.create).toBe(0)

      release()

      await screen.findByText(/با موفقیت تغییر کرد/)

      expect(requests.create).toBe(0)

      console.info(
        'CATALOG_CROSS_MUTATION_LOCK=SUCCESS',
      )
    } finally {
      release()
      scroll.mockRestore()
    }
  })

  it('does not publish late success after session closure', async () => {
    const {
      user,
      requests,
      queryClient,
      mutationScope,
    } = await openCatalog({
      permissions: ['food.add_side'],
    })

    let calls = 0
    let release!: () => void

    const pending = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.post(`${base}/sides`, async () => {
        calls += 1

        await pending

        return HttpResponse.json(
          { ...side, id: 101 },
          { status: 201 },
        )
      }),
    )

    try {
      await openSideForm(user)

      await user.type(
        screen.getByLabelText('نام', { exact: true }),
        'گزینه نشست قبلی',
      )

      await user.type(
        screen.getByLabelText('قیمت (تومان)', {
          exact: true,
        }),
        '25000',
      )

      await user.click(
        screen.getByRole('button', {
          name: 'افزودن گزینه',
        }),
      )

      await waitFor(() => {
        expect(calls).toBe(1)
      })

      await act(async () => {
        mutationScope.close()
        release()
      })

      await waitFor(() => {
        expect(queryClient.isMutating()).toBe(0)
      })

      expect(
        screen.queryByText('پیش‌غذا اضافه شد.'),
      ).not.toBeInTheDocument()

      expect(requests.sides).toBe(1)

      console.info(
        'CATALOG_SESSION_LIFECYCLE_SAFETY=SUCCESS',
      )
    } finally {
      release()
    }
  })
})

describe('Catalog menu selection safety', () => {
  it('does not create a menu when no valid foods remain', async () => {
    const { user, requests } = await openCatalog({
      permissions: ['food.add_menu'],
    })

    await user.click(
      screen.getByText('افزودن', {
        selector: 'summary',
      }),
    )

    await user.click(
      screen.getByText('ثبت منوی روز', {
        selector: 'summary',
      }),
    )

    server.use(
      http.get(`${base}/foods`, () =>
        HttpResponse.json([]),
      ),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'تازه‌سازی کاتالوگ',
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: 'تازه‌سازی کاتالوگ',
        }),
      ).toBeEnabled()
    })

    const submit = screen.getByRole('button', {
      name: /^ثبت منو$/,
    })

    expect(submit).toBeDisabled()

    const form = submit.closest('form')

    expect(form).not.toBeNull()

    await act(async () => {
      fireEvent.submit(form!)
    })

    expect(requests.menu).toBe(0)
  })

  it('uses a valid category when the previous category is unavailable', async () => {
    const { user } = await openCatalog({
      permissions: ['food.add_menu'],
    })

    let payload: unknown

    await user.click(
      screen.getByText('افزودن', {
        selector: 'summary',
      }),
    )

    await user.click(
      screen.getByText('ثبت منوی روز', {
        selector: 'summary',
      }),
    )

    expect(
      screen.getByLabelText('دسته منو'),
    ).toHaveValue('1')

    server.use(
      http.get(`${base}/menu-categories`, () =>
        HttpResponse.json([
          {
            id: 2,
            name: 'فرنگی',
            slug: 'international',
            sort_order: 2,
            is_active: true,
          },
        ]),
      ),

      http.post(`${base}/menus`, async ({ request }) => {
        payload = await request.json()

        return HttpResponse.json(
          { id: 51 },
          { status: 201 },
        )
      }),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'تازه‌سازی کاتالوگ',
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByLabelText('دسته منو'),
      ).toHaveValue('2')

      expect(
        screen.getByRole('button', {
          name: /^ثبت منو$/,
        }),
      ).toBeEnabled()
    })

    await user.click(
      screen.getByRole('button', {
        name: /^ثبت منو$/,
      }),
    )

    await screen.findByText('منوی این روز ثبت شد.')

    expect(payload).toMatchObject({
      food: 1,
      category: 2,
    })
  })
})

describe('Catalog category management', () => {
  it('creates a category and refreshes the menu selection', async () => {
    const { user, requests } = await openCatalog({
      permissions: [
        'food.add_menucategory',
        'food.add_menu',
      ],
    })

    const categories = [{
      id: 1,
      name: 'ایرانی',
      slug: 'iranian',
      sort_order: 1,
      is_active: true,
    }]

    let calls = 0
    let payload: unknown

    server.use(
      http.get(`${base}/menu-categories`, () => {
        requests.categories += 1
        return HttpResponse.json(categories)
      }),

      http.post(`${base}/menu-categories`, async ({ request }) => {
        calls += 1
        payload = await request.json()

        const created = {
          id: 2,
          name: 'غذای ویژه',
          slug: 'c2',
          sort_order: 3,
          is_active: true,
        }

        categories.push(created)

        return HttpResponse.json(created, { status: 201 })
      }),
    )

    await user.click(
      screen.getByText('افزودن', { selector: 'summary' }),
    )

    await user.click(
      screen.getByText('افزودن دسته‌بندی', {
        selector: 'summary',
      }),
    )

    await user.type(
      screen.getByLabelText('نام دسته‌بندی'),
      'غذای ویژه',
    )

    const order = screen.getByLabelText('ترتیب نمایش')

    await user.clear(order)
    await user.type(order, '3')

    await user.click(
      screen.getByRole('button', {
        name: 'افزودن دسته‌بندی',
      }),
    )

    await screen.findByText('دسته‌بندی جدید اضافه شد.')

    await user.click(
      screen.getByText('ثبت منوی روز', {
        selector: 'summary',
      }),
    )

    await waitFor(() => {
      expect(screen.getByLabelText('دسته منو'))
        .toHaveValue('2')
    })

    expect(
      screen.getByRole('option', { name: 'غذای ویژه' }),
    ).toBeInTheDocument()

    expect(payload).toEqual({
      name: 'غذای ویژه',
      sort_order: 3,
      is_active: true,
    })

    expect(calls).toBe(1)

    expect(requests).toEqual({
      foods: 1,
      sides: 1,
      drinks: 1,
      categories: 2,
      create: 0,
      update: 0,
      menu: 0,
    })
  })

  it('updates and deactivates a category', async () => {
    const { user, requests } = await openCatalog({
      permissions: [
        'food.view_menucategory',
        'food.change_menucategory',
        'food.add_menu',
      ],
    })

    let category = {
      id: 1,
      name: 'ایرانی',
      slug: 'iranian',
      sort_order: 1,
      is_active: true,
    }

    let managedReads = 0
    let patches = 0
    let payload: unknown

    server.use(
      http.get(`${base}/menu-categories`, ({ request }) => {
        const url = new URL(request.url)

        if (url.searchParams.get('include_inactive') === 'true') {
          managedReads += 1
          return HttpResponse.json([category])
        }

        requests.categories += 1

        return HttpResponse.json(
          category.is_active ? [category] : [],
        )
      }),

      http.patch(`${base}/menu-categories/1`, async ({ request }) => {
        patches += 1
        payload = await request.json()

        category = {
          ...category,
          ...payload as Partial<typeof category>,
        }

        return HttpResponse.json(category)
      }),
    )

    await user.click(
      screen.getByText('فهرست منو', {
        selector: 'summary',
      }),
    )

    await user.click(
      await screen.findByRole('button', {
        name: 'ویرایش ایرانی',
      }),
    )

    const name = screen.getByLabelText('نام دسته‌بندی')
    const order = screen.getByLabelText('ترتیب نمایش')

    await user.clear(name)
    await user.type(name, 'غذای اصلی')

    await user.clear(order)
    await user.type(order, '4')

    await user.click(
      screen.getByLabelText('دسته‌بندی فعال باشد'),
    )

    await user.click(
      screen.getByRole('button', {
        name: 'ذخیره تغییرات',
      }),
    )

    await screen.findByText('دسته‌بندی ویرایش شد.')

    expect(
      await screen.findByRole('button', {
        name: 'ویرایش غذای اصلی',
      }),
    ).toBeInTheDocument()

    expect(screen.getByText('غیرفعال'))
      .toBeInTheDocument()

    expect(payload).toEqual({
      name: 'غذای اصلی',
      sort_order: 4,
      is_active: false,
    })

    expect(category.slug).toBe('iranian')
    expect(patches).toBe(1)
    expect(managedReads).toBe(2)
    expect(requests.categories).toBe(2)

    await user.click(
      screen.getByText('افزودن', {
        selector: 'summary',
      }),
    )

    await user.click(
      screen.getByText('ثبت منوی روز', {
        selector: 'summary',
      }),
    )

    expect(
      screen.queryByRole('option', { name: 'غذای اصلی' }),
    ).not.toBeInTheDocument()

    expect(
      screen.getByRole('button', { name: /^ثبت منو$/ }),
    ).toBeDisabled()

    expect(requests.foods).toBe(1)
    expect(requests.sides).toBe(1)
    expect(requests.drinks).toBe(1)
  })
})
