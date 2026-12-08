import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { renderWithQueryClient } from '@tests/support/queryClient'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'

import CatalogInventory from '@/features/catalog/components/CatalogInventory'
import { server } from '@tests/support/server'
import { ApiError, apiClient } from '@/api/client'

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

function renderInventory() {
  const onChanged = vi.fn(async () => {})

  renderWithQueryClient(
    <CatalogInventory
      foods={[food]}
      sides={[]}
      drinks={[]}
      onChanged={onChanged}
      canEdit={{ foods: true, sides: true, drinks: true }}
    />,
  )

  return { onChanged }
}

async function openFoodEditor() {
  const user = userEvent.setup()

  await user.click(screen.getByText('غذاها (1)'))
  await user.click(screen.getByRole('button', { name: 'ویرایش' }))

  return user
}

describe('CatalogInventory food image editing', () => {
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:food-preview'),
    })

    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    })
  })

  it('previews and uploads a new image with multipart FormData', async () => {
    const requestSpy = vi.spyOn(apiClient, 'request').mockResolvedValue({
      data: { id: 1, name: food.name },
      status: 200,
      statusText: 'OK',
      headers: {},
      config: { headers: {} },
    } as never)

    const { onChanged } = renderInventory()
    const user = await openFoodEditor()

    const image = screen.getByAltText('تصویر غذای آزمایشی')

    expect(image).toHaveAttribute(
      'src',
      '/static/images/defaults/default-food.webp',
    )

    const file = new File(
      ['test-image'],
      'test-food.png',
      { type: 'image/png' },
    )

    await user.upload(
      screen.getByLabelText('انتخاب تصویر جدید'),
      file,
    )

    expect(image).toHaveAttribute('src', 'blob:food-preview')

    await user.click(
      screen.getByRole('button', { name: 'ذخیره تغییرات' }),
    )

    await waitFor(() => {
      expect(onChanged).toHaveBeenCalledTimes(1)
    })

    expect(requestSpy).toHaveBeenCalledTimes(1)

    const config = requestSpy.mock.calls[0][0]

    expect(config.url).toBe('/foods/1')
    expect(config.method).toBe('PATCH')

    const body = config.data
    expect(body).toBeInstanceOf(FormData)

    const form = body as FormData
    expect(form.get('name')).toBe(food.name)
    expect(form.get('price')).toBe('100000')
    expect(form.get('container_price')).toBe('10000')

    const uploadedFile = form.get('image')
    expect(uploadedFile).toBeInstanceOf(File)
    expect((uploadedFile as File).name).toBe('test-food.png')
  })

  it('preserves the existing image when editing only the price', async () => {
    let contentType = ''
    let payload: unknown = null

    server.use(
      http.patch('*/api/v1/foods/1', async ({ request }) => {
        contentType = request.headers.get('content-type') ?? ''
        payload = await request.json()

        return HttpResponse.json({ id: 1 })
      }),
    )

    const { onChanged } = renderInventory()
    const user = await openFoodEditor()

    const priceInput = screen.getByLabelText('قیمت (تومان)')

    await user.clear(priceInput)
    await user.type(priceInput, '125000')

    await user.click(
      screen.getByRole('button', { name: 'ذخیره تغییرات' }),
    )

    await waitFor(() => {
      expect(onChanged).toHaveBeenCalledTimes(1)
    })

    expect(contentType).toContain('application/json')
    expect(payload).toMatchObject({
      name: food.name,
      price: 125000,
      container_price: 10000,
    })

    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('keeps the editor open and shows an error if upload fails', async () => {
    const requestSpy = vi.spyOn(apiClient, 'request').mockRejectedValue(
      new ApiError(400, {
        image: ['فرمت تصویر نامعتبر است.'],
      }),
    )

    const { onChanged } = renderInventory()
    const user = await openFoodEditor()

    const file = new File(
      ['invalid-image'],
      'invalid.png',
      { type: 'image/png' },
    )

    await user.upload(
      screen.getByLabelText('انتخاب تصویر جدید'),
      file,
    )

    await user.click(
      screen.getByRole('button', { name: 'ذخیره تغییرات' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'فرمت تصویر نامعتبر است.',
    )

    expect(requestSpy).toHaveBeenCalledTimes(1)
    expect(onChanged).not.toHaveBeenCalled()

    expect(
      screen.getByRole('button', { name: 'ذخیره تغییرات' }),
    ).toBeInTheDocument()
  })

})

describe('CatalogInventory permissions', () => {
  it('hides food editing when change_food is not granted', async () => {
    renderWithQueryClient(
      <CatalogInventory
        foods={[food]}
        sides={[]}
        drinks={[]}
        canEdit={{ foods: false, sides: false, drinks: false }}
        onChanged={vi.fn(async () => {})}
      />,
    )

    const user = userEvent.setup()
    await user.click(screen.getByText('غذاها (1)'))

    expect(
      screen.queryByRole('button', { name: 'ویرایش' }),
    ).not.toBeInTheDocument()

    expect(
      screen.getByText('غذای آزمایشی'),
    ).toBeInTheDocument()
  })

  it('allows food editing when change_food is granted', async () => {
    renderWithQueryClient(
      <CatalogInventory
        foods={[food]}
        sides={[]}
        drinks={[]}
        canEdit={{ foods: true, sides: false, drinks: false }}
        onChanged={vi.fn(async () => {})}
      />,
    )

    const user = userEvent.setup()
    await user.click(screen.getByText('غذاها (1)'))

    expect(
      screen.getByRole('button', { name: 'ویرایش' }),
    ).toBeInTheDocument()
  })
})

describe('Catalog image preview lifecycle', () => {
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn()
        .mockReturnValueOnce('blob:first-preview')
        .mockReturnValueOnce('blob:second-preview'),
    })

    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    })
  })

  it('releases the previous object URL after selecting another image', async () => {
    renderWithQueryClient(
      <CatalogInventory
        foods={[food]}
        sides={[]}
        drinks={[]}
        onChanged={vi.fn(async () => {})}
        canEdit={{
          foods: true,
          sides: true,
          drinks: true,
        }}
      />,
    )

    const user = await openFoodEditor()

    const input = screen.getByLabelText(
      'انتخاب تصویر جدید',
    )

    await user.upload(
      input,
      new File(
        ['first-image'],
        'first.png',
        { type: 'image/png' },
      ),
    )

    await user.upload(
      input,
      new File(
        ['second-image'],
        'second.png',
        { type: 'image/png' },
      ),
    )

    expect(
      URL.revokeObjectURL,
    ).toHaveBeenCalledWith(
      'blob:first-preview',
    )

    expect(
      screen.getByAltText('تصویر غذای آزمایشی'),
    ).toHaveAttribute(
      'src',
      'blob:second-preview',
    )

    expect(
      URL.revokeObjectURL,
    ).not.toHaveBeenCalledWith(
      'blob:second-preview',
    )
  })

  it('releases the current object URL on unmount', async () => {
    const view = renderWithQueryClient(
      <CatalogInventory
        foods={[food]}
        sides={[]}
        drinks={[]}
        onChanged={vi.fn(async () => {})}
        canEdit={{
          foods: true,
          sides: true,
          drinks: true,
        }}
      />,
    )

    const user = await openFoodEditor()

    await user.upload(
      screen.getByLabelText('انتخاب تصویر جدید'),
      new File(
        ['temporary-image'],
        'temporary.png',
        { type: 'image/png' },
      ),
    )

    view.unmount()

    expect(
      URL.revokeObjectURL,
    ).toHaveBeenCalledWith(
      'blob:first-preview',
    )
  })
})
