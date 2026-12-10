import { useImagePreview } from '@/hooks/useImagePreview'
import { useState, useRef } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import type { User } from '@/api/types'
import { queryKeys } from '@/app/queryKeys'
import { hasPermission } from '@/app/permissions'
import { useSessionLifecycle } from '@/hooks/useSessionLifecycle'
import { addDays, dateToIso } from '@/utils/date'
import { getApiMessage } from '@/utils/errors'

import { useCatalogMutations } from '@/features/catalog/mutations'
import type {
  CatalogKind,
  CatalogOptionKind,
  MenuCategoryInput,
  MenuCategoryUpdateInput,
} from '@/features/catalog/types'

import { useCatalog } from './useCatalog'
import { useCatalogMutationLock } from './useCatalogMutationLock'

export function useCatalogCreation(user: User) {
  const mutations = useCatalogMutations()
  const queryClient = useQueryClient()
  const { canUpdateUI } = useSessionLifecycle()

  const mutationLock = useCatalogMutationLock()

  const submitting = mutationLock.busy



  function beginSubmission() {
    if (!canUpdateUI()) return false

    return mutationLock.acquire()
  }

  function checkCatalogRefresh(kind: CatalogKind) {
    if (
      queryClient.getQueryState(
        queryKeys.catalog[kind],
      )?.status === 'error'
    ) {
      setError(
        'عملیات انجام شد، اما تازه‌سازی کاتالوگ ناموفق بود. لطفاً فهرست را دوباره تازه‌سازی کنید.',
      )
    }
  }

  const {
    foods,
    sides,
    drinks,
    categories,
    loading,
    refreshing,
    error: catalogError,
    refreshAll,
  } = useCatalog()
  const [foodName, setFoodName] = useState('')
  const [foodPrice, setFoodPrice] = useState('')
  const [containerPrice, setContainerPrice] = useState('')
  const {
    file: foodImage,
    preview: foodImagePreview,
    selectImage: selectFoodPreview,
    clearImage: clearFoodPreview,
  } = useImagePreview()
  const foodImageInputRef = useRef<HTMLInputElement>(null)
  const {
    file: itemImage,
    preview: itemImagePreview,
    selectImage: selectItemPreview,
    clearImage: clearItemPreview,
  } = useImagePreview()
  const itemImageInputRef = useRef<HTMLInputElement>(null)
  const [menuDate, setMenuDate] = useState(dateToIso(addDays(new Date(), 1)))
  const [preferredFood, setSelectedFood] = useState('')
  const [preferredCategory, setMenuCategory] = useState('')

  const selectedFood = foods.some(
    (food) => String(food.id) === preferredFood,
  )
    ? preferredFood
    : String(foods[0]?.id ?? '')

  const menuCategory = categories.some(
    (category) => String(category.id) === preferredCategory,
  )
    ? preferredCategory
    : String(categories[0]?.id ?? '')
  const [kind, setKind] = useState<CatalogOptionKind>('sides')

  const canAddFood = hasPermission(user, 'food.add_food')
  const canAddMenu = hasPermission(user, 'food.add_menu')
  const canAddSide = hasPermission(user, 'food.add_side')
  const canAddDrink = hasPermission(user, 'food.add_drink')
  const canAddCategory = hasPermission(user, 'food.add_menucategory')
  const canEditCategory = hasPermission(user, 'food.change_menucategory')

  const canAddAny =
    canAddFood ||
    canAddCategory ||
    canAddMenu ||
    canAddSide ||
    canAddDrink

  const selectedKind: CatalogOptionKind =
    (kind === 'sides' && canAddSide) ||
    (kind === 'drinks' && canAddDrink)
      ? kind
      : canAddSide ? 'sides' : 'drinks'
  const [itemName, setItemName] = useState('')
  const [itemPrice, setItemPrice] = useState('')
  const [notice, setNotice] = useState('')
  const [editNotice, setEditNotice] = useState('')
  const [error, setError] = useState('')



  async function loadCatalog() {
    setError('')
    await refreshAll()
  }

  async function createFood(event: FormEvent) {
    event.preventDefault()
    if (!hasPermission(user, 'food.add_food')) return
    if (!beginSubmission()) return

    setError('')
    setNotice('')
    try {
      const formData = new FormData()
      formData.append('name', foodName.trim())
      formData.append('price', String(Number(foodPrice)))
      formData.append('container_price', String(Number(containerPrice)))

      if (foodImage) {
        formData.append('image', foodImage)
      }

      const created = await mutations.create.mutateAsync({
        kind: 'foods',
        body: formData,
      })

      if (!canUpdateUI()) return

      setFoodName('')
      setFoodPrice('')
      setContainerPrice('')
      clearFoodPreview()

      if (foodImageInputRef.current) {
        foodImageInputRef.current.value = ''
      }

      setNotice('غذا به کاتالوگ اضافه شد.')
      setSelectedFood(created.id.toString())
      checkCatalogRefresh('foods')
    } catch (saveError) {
      if (canUpdateUI()) {
        setError(getApiMessage(saveError))
      }
    } finally {
      mutationLock.release()
    }
  }

  async function createCatalogItem(event: FormEvent) {
    event.preventDefault()
    const requiredPermission = selectedKind === 'sides'
      ? 'food.add_side'
      : 'food.add_drink'
    if (!hasPermission(user, requiredPermission)) return
    if (!beginSubmission()) return

    setError('')
    setNotice('')
    try {
      let body: string | FormData = JSON.stringify({
        name: itemName.trim(),
        price: Number(itemPrice),
      })

      if (itemImage) {
        const formData = new FormData()
        formData.append('name', itemName.trim())
        formData.append('price', String(Number(itemPrice)))
        formData.append('image', itemImage)
        body = formData
      }

      await mutations.create.mutateAsync({
        kind: selectedKind,
        body,
      })

      if (!canUpdateUI()) return

      setItemName('')
      setItemPrice('')
      clearItemPreview()

      if (itemImageInputRef.current) {
        itemImageInputRef.current.value = ''
      }

      setNotice(selectedKind === 'sides' ? 'پیش‌غذا اضافه شد.' : 'نوشیدنی اضافه شد.')
      checkCatalogRefresh(selectedKind)
    } catch (saveError) {
      if (canUpdateUI()) {
        setError(getApiMessage(saveError))
      }
    } finally {
      mutationLock.release()
    }
  }

  function checkCategoryRefresh() {
    const failed = queryClient.getQueryCache()
      .findAll({
        queryKey: queryKeys.catalog.categories,
        type: 'active',
      })
      .some(query => query.state.status === 'error')

    if (failed) {
      setError(
        'دسته‌بندی ذخیره شد، اما تازه‌سازی فهرست ناموفق بود.',
      )
    }
  }

  async function createCategory(
    input: MenuCategoryInput,
  ): Promise<boolean> {
    if (!canAddCategory || !beginSubmission()) return false

    setError('')
    setNotice('')
    setEditNotice('')

    try {
      const created = await mutations.createCategory.mutateAsync(input)

      if (!canUpdateUI()) return false

      if (created.is_active) {
        setMenuCategory(String(created.id))
      }

      setNotice('دسته‌بندی جدید اضافه شد.')
      checkCategoryRefresh()

      return true
    } catch (saveError) {
      if (canUpdateUI()) {
        setError(getApiMessage(saveError))
      }

      return false
    } finally {
      mutationLock.release()
    }
  }

  async function updateCategory(
    input: MenuCategoryUpdateInput,
  ): Promise<boolean> {
    if (!canEditCategory || !beginSubmission()) return false

    setError('')
    setNotice('')
    setEditNotice('')

    try {
      await mutations.updateCategory.mutateAsync(input)

      if (!canUpdateUI()) return false

      setNotice('دسته‌بندی ویرایش شد.')
      checkCategoryRefresh()

      return true
    } catch (saveError) {
      if (canUpdateUI()) {
        setError(getApiMessage(saveError))
      }

      return false
    } finally {
      mutationLock.release()
    }
  }

  async function createMenu(event: FormEvent) {
    event.preventDefault()
    if (!hasPermission(user, 'food.add_menu')) return

    if (!selectedFood || !menuCategory || refreshing || catalogError) {
      return
    }

    if (!beginSubmission()) return
    setError('')
    setNotice('')
    try {
      await mutations.createMenu.mutateAsync({
        date: menuDate,
        food: Number(selectedFood),
        category: Number(menuCategory),
      })

      if (!canUpdateUI()) return

      setNotice('منوی این روز ثبت شد.')

      const failedWeeklyRefresh = queryClient
        .getQueryCache()
        .findAll({
          queryKey: queryKeys.reservations.weeklyRoot,
          type: 'active',
        })
        .some((query) => query.state.status === 'error')

      if (failedWeeklyRefresh) {
        setError(
          'منو ثبت شد، اما تازه‌سازی اطلاعات رزرو ناموفق بود.',
        )
      }
    } catch (saveError) {
      if (canUpdateUI()) {
        setError(getApiMessage(saveError))
      }
    } finally {
      mutationLock.release()
    }
  }

  function selectFoodImage(file: File | null) {
    selectFoodPreview(file)
  }

  function clearFoodImage() {
    clearFoodPreview()

    if (foodImageInputRef.current) {
      foodImageInputRef.current.value = ''
    }
  }

  function selectItemImage(file: File | null) {
    selectItemPreview(file)
  }

  function clearItemImage() {
    clearItemPreview()

    if (itemImageInputRef.current) {
      itemImageInputRef.current.value = ''
    }
  }

  async function handleInventoryChanged(message: string) {
    if (!canUpdateUI()) return

    setEditNotice(message)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return {
    foods,
    sides,
    drinks,
    categories,
    loading,
    refreshing,
    catalogError,
    submitting,
    foodName,
    setFoodName,
    foodPrice,
    setFoodPrice,
    containerPrice,
    setContainerPrice,
    foodImagePreview,
    foodImageInputRef,
    selectFoodImage,
    clearFoodImage,
    itemImagePreview,
    itemImageInputRef,
    selectItemImage,
    clearItemImage,
    menuDate,
    setMenuDate,
    selectedFood,
    setSelectedFood,
    menuCategory,
    setMenuCategory,
    selectedKind,
    setKind,
    canAddFood,
    canAddMenu,
    canAddSide,
    canAddDrink,
    canAddAny,
    canAddCategory,
    canEditCategory,
    itemName,
    setItemName,
    itemPrice,
    setItemPrice,
    notice,
    editNotice,
    error,
    loadCatalog,
    createFood,
    createCatalogItem,
    createMenu,
    createCategory,
    updateCategory,
    handleInventoryChanged,
  }
}
