import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Layers, Pencil } from 'lucide-react'

import ErrorMessage from '@/components/ui/ErrorMessage'
import LoadingRows from '@/components/ui/LoadingRows'
import { useSessionLifecycle } from '@/hooks/useSessionLifecycle'
import { getApiMessage } from '@/utils/errors'

import { catalogQueries } from '../queries'
import type {
  MenuCategoryUpdateInput,
} from '../types'

import CatalogCategoryForm from './CatalogCategoryForm'

type Props = {
  canEdit: boolean
  submitting: boolean
  onUpdate: (
    input: MenuCategoryUpdateInput,
  ) => Promise<boolean>
}

export default function CatalogCategoryInventory({
  canEdit,
  submitting,
  onUpdate,
}: Props) {
  const { canUpdateUI } = useSessionLifecycle()

  const query = useQuery(
    catalogQueries.managedCategories(),
  )

  const [editingId, setEditingId] =
    useState<number | null>(null)

  const categories = query.data ?? []

  return (
    <section className="grid min-w-0 gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-ink">
          دسته‌بندی‌های منو
        </h2>

        <span className="text-xs text-muted">
          {categories.length} دسته‌بندی
        </span>
      </div>

      {query.isPending && <LoadingRows />}

      {query.isError && (
        <>
          <ErrorMessage message={getApiMessage(query.error)} />

          <button
            type="button"
            onClick={() => void query.refetch()}
            disabled={query.isFetching || submitting}
            className="justify-self-center rounded-lg border border-line px-4 py-2 text-sm"
          >
            تلاش مجدد
          </button>
        </>
      )}

      {query.isSuccess && categories.length === 0 && (
        <p className="rounded-lg border border-line p-4 text-center text-sm text-muted">
          هنوز دسته‌بندی ثبت نشده است.
        </p>
      )}

      {categories.map(category => (
        <article
          key={category.id}
          className="grid min-w-0 gap-3 rounded-xl border border-line bg-surface p-3"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <Layers size={22} />
            </div>

            <div className="grid min-w-0 flex-1 gap-1">
              <h3 className="break-words text-sm font-bold text-ink">
                {category.name}
              </h3>

              <span className="text-xs text-muted">
                ترتیب نمایش: {category.sort_order}
              </span>

              <span
                dir="ltr"
                className="justify-self-start break-all text-xs text-muted"
              >
                {category.slug}
              </span>

              <span
                className={`text-xs font-medium ${
                  category.is_active
                    ? 'text-green-700 dark:text-green-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {category.is_active ? 'فعال' : 'غیرفعال'}
              </span>
            </div>

            {canEdit && editingId !== category.id && (
              <button
                type="button"
                disabled={submitting || editingId !== null || query.isError}
                onClick={() => setEditingId(category.id)}
                aria-label={`ویرایش ${category.name}`}
                className="flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-line px-3 text-xs font-medium hover:bg-active"
              >
                <Pencil size={14} />
                ویرایش
              </button>
            )}
          </div>

          {canEdit && editingId === category.id && (
            <div className="border-t border-line pt-3">
              <CatalogCategoryForm
                key={category.id}
                category={category}
                submitting={submitting || query.isError}
                onCancel={() => setEditingId(null)}
                onSubmit={async body => {
                  const success = await onUpdate({
                    id: category.id,
                    body,
                  })

                  if (success && canUpdateUI()) {
                    setEditingId(null)
                  }

                  return success && canUpdateUI()
                }}
              />
            </div>
          )}
        </article>
      ))}
    </section>
  )
}
