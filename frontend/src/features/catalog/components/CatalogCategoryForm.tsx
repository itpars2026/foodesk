import { useState } from 'react'
import type { FormEvent } from 'react'

import type { MenuCategory } from '@/api/types'
import type { MenuCategoryInput } from '../types'

type Props = {
  category?: MenuCategory
  submitting: boolean
  onSubmit: (input: MenuCategoryInput) => Promise<boolean>
  onCancel?: () => void
}

export default function CatalogCategoryForm({
  category,
  submitting,
  onSubmit,
  onCancel,
}: Props) {
  const [name, setName] = useState(category?.name ?? '')
  const [order, setOrder] = useState(
    String(category?.sort_order ?? 0),
  )
  const [active, setActive] = useState(
    category?.is_active ?? true,
  )

  const normalizedName = name.trim()
  const sortOrder = Number(order)

  const valid =
    normalizedName.length > 0 &&
    normalizedName.length <= 100 &&
    /^\d+$/.test(order) &&
    Number.isSafeInteger(sortOrder) &&
    sortOrder <= 2147483647

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!valid || submitting) return

    const success = await onSubmit({
      name: normalizedName,
      sort_order: sortOrder,
      is_active: active,
    })

    if (success && !category) {
      setName('')
      setOrder('0')
      setActive(true)
    }
  }

  return (
    <form
      onSubmit={submit}
      className="grid min-w-0 gap-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium">
          نام دسته‌بندی
          <input
            value={name}
            maxLength={100}
            required
            disabled={submitting}
            onChange={event => setName(event.target.value)}
            placeholder="مثلاً غذای ویژه"
            className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink"
          />
        </label>

        <label className="grid gap-1 text-sm font-medium">
          ترتیب نمایش
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={2147483647}
            step={1}
            required
            value={order}
            disabled={submitting}
            onChange={event => setOrder(event.target.value)}
            className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink"
          />
        </label>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={active}
          disabled={submitting}
          onChange={event => setActive(event.target.checked)}
          className="size-4 accent-accent"
        />
        دسته‌بندی فعال باشد
      </label>

      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="submit"
          disabled={!valid || submitting}
          className="min-h-11 rounded-lg bg-accent px-5 py-2 text-sm font-bold text-white disabled:opacity-50 sm:min-h-9"
        >
          {submitting
            ? 'در حال ثبت...'
            : category
              ? 'ذخیره تغییرات'
              : 'افزودن دسته‌بندی'}
        </button>

        {onCancel && (
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="min-h-11 rounded-lg border border-line px-5 py-2 text-sm font-medium sm:min-h-9"
          >
            انصراف
          </button>
        )}
      </div>
    </form>
  )
}
