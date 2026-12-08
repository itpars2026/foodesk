import { useImagePreview } from '@/hooks/useImagePreview'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSessionLifecycle } from '@/hooks/useSessionLifecycle'
import { queryKeys } from '@/app/queryKeys'
import { useCatalogMutations } from '@/features/catalog/mutations'
import { useCatalogMutationLock } from '@/features/catalog/hooks/useCatalogMutationLock'
import type { CatalogKind, FoodItem } from '@/features/catalog/types'
import type { CatalogItem } from '@/api/types'
import { getApiMessage } from '@/utils/errors'

type Kind = CatalogKind

export type CatalogInventoryProps = {
  foods: FoodItem[]
  sides: CatalogItem[]
  drinks: CatalogItem[]
  onChanged: (message: string) => Promise<void>
  canEdit: Record<Kind, boolean>
}

export function useCatalogInventory({
  foods,
  sides,
  drinks,
  onChanged,
  canEdit,
}: CatalogInventoryProps) {
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [containerPrice, setContainerPrice] = useState('')
  const {
    file: imageFile,
    preview: imagePreview,
    selectImage,
    clearImage,
  } = useImagePreview()
  const mutations = useCatalogMutations()
  const mutationLock = useCatalogMutationLock()
  const queryClient = useQueryClient()
  const { canUpdateUI } = useSessionLifecycle()


  const saving = mutations.update.isPending
  const busy = mutationLock.busy


  const [error, setError] = useState('')



  const sections: {
    kind: Kind
    title: string
    items: CatalogItem[]
  }[] = [
    { kind: 'foods', title: 'غذاها', items: foods },
    { kind: 'sides', title: 'پیش‌غذاها', items: sides },
    { kind: 'drinks', title: 'نوشیدنی‌ها', items: drinks },
  ]

  function startEdit(kind: Kind, item: CatalogItem) {
    if (!canEdit[kind] || busy) return
    setEditing(`${kind}:${item.id}`)
    clearImage()
    setName(item.name)
    setPrice(String(item.price))
    setContainerPrice(
      kind === 'foods'
        ? String((item as FoodItem).container_price)
        : '',
    )
    setError('')
  }

  async function save(kind: Kind, id: number) {
    if (!canEdit[kind] || !canUpdateUI()) return
    if (editing !== `${kind}:${id}`) return

    if (!name.trim() || price.trim() === '') {
      setError('نام و قیمت الزامی هستند.')
      return
    }

    const priceValue = Number(price)
    const containerValue = Number(containerPrice)

    if (
      !Number.isSafeInteger(priceValue) ||
      priceValue < 0 ||
      (kind === 'foods' &&
        (!Number.isSafeInteger(containerValue) || containerValue < 0))
    ) {
      setError('قیمت‌ها باید عدد صحیح و غیرمنفی باشند.')
      return
    }

    if (!mutationLock.acquire()) return

    setError('')

    try {
      let body: string | FormData

      if (imageFile) {
        const formData = new FormData()
        formData.append('name', name.trim())
        formData.append('price', String(priceValue))
        if (kind === 'foods') {
          formData.append('container_price', String(containerValue))
        }
        formData.append('image', imageFile)
        body = formData
      } else {
        body = JSON.stringify({
          name: name.trim(),
          price: priceValue,
          ...(kind === 'foods'
            ? { container_price: containerValue }
            : {}),
        })
      }

      await mutations.update.mutateAsync({
        kind,
        id,
        body,
      })

      if (!canUpdateUI()) return

      const itemType = kind === 'foods'
        ? 'غذا'
        : kind === 'sides'
          ? 'پیش‌غذا'
          : 'نوشیدنی'
      const message = `${itemType} «${name.trim()}» با موفقیت تغییر کرد.`
      const refreshFailed =
        queryClient.getQueryState(
          queryKeys.catalog[kind],
        )?.status === 'error'

      await onChanged(
        refreshFailed
          ? `${message} تازه‌سازی کاتالوگ ناموفق بود؛ لطفاً فهرست را دوباره تازه‌سازی کنید.`
          : message,
      )

      if (!canUpdateUI()) return

      clearImage()
      setEditing(null)
    } catch (err) {
      if (canUpdateUI()) {
        setError(getApiMessage(err))
      }
    } finally {
      mutationLock.release()
    }
  }

  const normalizedQuery = query.trim().toLocaleLowerCase()

  function toggleEdit(kind: Kind, item: CatalogItem) {
    if (busy) return

    if (editing === `${kind}:${item.id}`) {
      setEditing(null)
      clearImage()
    } else {
      startEdit(kind, item)
    }
  }

  return {
    query,
    setQuery,
    normalizedQuery,
    sections,
    editing,
    name,
    setName,
    price,
    setPrice,
    containerPrice,
    setContainerPrice,
    imagePreview,
    selectImage,
    saving,
    busy,
    error,
    save,
    toggleEdit,
  }
}
