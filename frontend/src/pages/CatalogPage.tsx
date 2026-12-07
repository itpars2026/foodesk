import FoodPicker from '../components/ui/FoodPicker'
import CatalogInventory from '../features/catalog/CatalogInventory'
import NotificationManagement from '../features/notifications/NotificationManagement'
import HolidayManagement from '../features/holidays/HolidayManagement'
import { RefreshCw } from 'lucide-react'
import { useState, useEffect, useRef } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useCatalogMutations } from '../features/catalog/mutations'
import { useCatalogMutationLock } from '../features/catalog/useCatalogMutationLock'
import { useSessionMutationScope } from '../app/sessionMutationScope'
import { queryKeys } from '../app/queryKeys'
import type { CatalogItem, User } from '../api/types'
import { useCatalog } from '../features/catalog/useCatalog'
import type { CatalogKind, CatalogOptionKind } from '../features/catalog/types'
import { hasPermission } from '../app/permissions'
import { buttonClass, iconButtonClass } from '../components/ui/buttonStyles'
import { addDays, dateToIso } from '../utils/date'
import { getApiMessage } from '../utils/errors'
import JalaliDatePicker from '../components/ui/JalaliDatePicker'
import ErrorMessage from '../components/ui/ErrorMessage'
import LoadingRows from '../components/ui/LoadingRows'

export default function CatalogPage({ user }: { user: User }) {
  const mutations = useCatalogMutations()
  const queryClient = useQueryClient()
  const scope = useSessionMutationScope()

  const mountedRef = useRef(false)
  const mutationLock = useCatalogMutationLock()

  const submitting = mutationLock.busy

  useEffect(() => {
    mountedRef.current = true

    return () => {
      mountedRef.current = false
    }
  }, [])

  function canUpdateUI() {
    return mountedRef.current && scope.isActive()
  }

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
  const [foodImage, setFoodImage] = useState<File | null>(null)
  const [foodImagePreview, setFoodImagePreview] = useState<string | null>(null)
  const foodImageInputRef = useRef<HTMLInputElement>(null)
  const [itemImage, setItemImage] = useState<File | null>(null)
  const [itemImagePreview, setItemImagePreview] = useState<string | null>(null)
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
  const canAddAny = canAddFood || canAddMenu || canAddSide || canAddDrink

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

  useEffect(() => {
    return () => {
      if (foodImagePreview) URL.revokeObjectURL(foodImagePreview)
    }
  }, [foodImagePreview])

  useEffect(() => {
    return () => {
      if (itemImagePreview) URL.revokeObjectURL(itemImagePreview)
    }
  }, [itemImagePreview])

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
      setFoodImage(null)
      setFoodImagePreview(null)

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
      setItemImage(null)
      setItemImagePreview(null)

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

  return <section className="min-w-0" aria-labelledby="catalog-title">
    <div className="mb-[25px] flex items-end justify-between gap-[18px] max-[680px]:mb-[18px] max-[680px]:items-start [&_h1]:m-0 [&_h1]:text-[clamp(26px,3vw,34px)] [&_h1]:leading-[1.35] [&_h1]:tracking-[-0.8px] max-[680px]:[&_h1]:text-[27px]"><div><p className="mt-0 mb-2 text-xs font-bold text-accent">ویژهٔ HR</p><h1 id="catalog-title">مدیریت منو و اعلان‌ها</h1><p className="mt-[7px] mb-0 text-sm leading-[1.7] text-muted max-[680px]:max-w-[440px] max-[680px]:text-xs">منوی روز، کاتالوگ غذاها و اعلان‌های سازمانی را مدیریت کن.</p></div><button aria-label="تازه‌سازی کاتالوگ" className={iconButtonClass} onClick={() => void loadCatalog()} disabled={refreshing || submitting} type="button"><RefreshCw size={18} className={refreshing ? "animate-spin" : undefined} /></button></div>
    {editNotice && (
      <p
        role="status"
        aria-live="polite"
        className="mb-[14px] rounded-lg border border-[#e8c976] dark:border-line bg-[#fff5cf] dark:bg-raised px-4 py-3 text-sm font-medium text-[#805b12] dark:text-ink"
      >
        {editNotice}
      </p>
    )}
    {notice && <p className="mb-[14px] rounded-[9px] border border-[#c9e5d7] dark:border-line bg-[#f0faf4] dark:bg-raised p-[14px] leading-[1.8] text-[#176441] dark:text-ink" role="status">{notice}</p>}
    {error && <ErrorMessage message={error} />}
    {catalogError && catalogError !== error && (
      <ErrorMessage message={catalogError} />
    )}
    {loading ? <LoadingRows /> : <div className="grid gap-4">
      {canAddAny && (
      <details className="open:z-30 relative group overflow-visible rounded-xl border border-line bg-surface">
        <summary className="cursor-pointer bg-accent-soft dark:bg-active px-5 py-5 text-base font-bold text-accent hover:bg-active">
          مدیریت منو
        </summary>
        <div className="grid grid-cols-1 gap-3 bg-raised p-4">
{canAddFood && (
      <details className="open:z-30 relative min-w-0 overflow-visible rounded-xl border border-line bg-surface">
  <summary className="cursor-pointer border-b border-line bg-raised px-5 py-4 text-sm font-semibold text-ink hover:bg-active">افزودن غذا</summary>
<div className="p-3 pt-0"><section className="min-w-0 rounded-xl border border-line bg-surface p-[18px]"><h2 className="mt-0 mb-[15px] text-base">افزودن غذا</h2><form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={(event) => void createFood(event)}><fieldset disabled={submitting} className="contents"><label className="flex flex-col gap-2 mb-[17px] text-sm font-semibold text-ink !m-0 col-span-full">نام غذا<input className="min-h-[46px] w-full rounded-[9px] border border-line bg-surface px-[13px] py-[10px] text-ink" onChange={(event) => setFoodName(event.target.value)} required value={foodName} /></label><label className="flex flex-col gap-2 mb-[17px] text-sm font-semibold text-ink !m-0">قیمت غذا (تومان)<input className="min-h-[46px] w-full rounded-[9px] border border-line bg-surface px-[13px] py-[10px] text-ink" min={0} onChange={(event) => setFoodPrice(event.target.value)} required type="number" value={foodPrice} /></label><label className="flex flex-col gap-2 mb-[17px] text-sm font-semibold text-ink !m-0">قیمت ظرف (تومان)<input className="min-h-[46px] w-full rounded-[9px] border border-line bg-surface px-[13px] py-[10px] text-ink" min={0} onChange={(event) => setContainerPrice(event.target.value)} required type="number" value={containerPrice} /></label>
<div className="col-span-full grid min-w-0 gap-3 rounded-xl border border-line bg-raised p-3">
  <label
    htmlFor="new-food-image"
    className="text-sm font-semibold text-ink"
  >
    تصویر غذا (اختیاری)
  </label>

  <input
    ref={foodImageInputRef}
    id="new-food-image"
    type="file"
    accept="image/jpeg,image/png,image/webp"
    className="block w-full min-w-0 rounded-lg border border-line bg-surface p-2 text-sm text-ink file:me-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-accent-soft file:text-accent dark:file:bg-active dark:file:text-ink file:px-3 file:py-2"
    onChange={(event) => {
      const file = event.target.files?.[0] ?? null
      setFoodImage(file)
      setFoodImagePreview(file ? URL.createObjectURL(file) : null)
    }}
  />

  {foodImagePreview && (
    <div className="flex flex-wrap items-center gap-3">
      <img
        src={foodImagePreview}
        alt="پیش‌نمایش تصویر غذای جدید"
        className="h-28 w-28 rounded-xl border border-line bg-surface object-cover"
      />

      <button
        type="button"
        className="min-h-10 rounded-lg border border-line bg-surface px-4 text-sm"
        onClick={() => {
          setFoodImage(null)
          setFoodImagePreview(null)
          if (foodImageInputRef.current) {
            foodImageInputRef.current.value = ''
          }
        }}
      >
        حذف تصویر انتخاب‌شده
      </button>
    </div>
  )}

  <p className="m-0 text-xs text-muted">
    فرمت‌های مجاز: JPG، PNG و WebP. بدون انتخاب عکس، تصویر پیش‌فرض غذا نمایش داده می‌شود.
  </p>
</div>

<button className={buttonClass('primary', 'col-span-full')} disabled={submitting} type="submit">
  {submitting ? 'در حال ذخیره…' : 'افزودن غذا'}
</button></fieldset></form></section></div>
</details>
)}
{canAddMenu && (
      <details className="open:z-30 relative min-w-0 overflow-visible rounded-xl border border-line bg-surface">
  <summary className="cursor-pointer border-b border-line bg-raised px-5 py-4 text-sm font-semibold text-ink hover:bg-active">ثبت منوی روز</summary>
<div className="p-3 pt-0"><section className="min-w-0 rounded-xl border border-line bg-surface p-[18px]"><h2 className="mt-0 mb-[15px] text-base">ثبت منوی روز</h2><form className="grid gap-3" onSubmit={(event) => void createMenu(event)}><fieldset disabled={submitting} className="contents"><fieldset className="flex min-w-0 flex-col gap-2 !m-0 border-0 p-0"><legend className="mb-2 text-sm font-semibold text-ink">تاریخ</legend><JalaliDatePicker onChange={setMenuDate} required value={menuDate} /></fieldset><fieldset className="flex min-w-0 flex-col gap-2 !m-0 border-0 p-0"><legend className="mb-2 text-sm font-semibold text-ink">دسته منو</legend><select aria-label="دسته منو" required value={menuCategory} onChange={(event) => setMenuCategory(event.target.value)} className="min-h-[44px] rounded-lg border border-line bg-surface px-3 text-ink">{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></fieldset><fieldset className="flex min-w-0 flex-col gap-2 !m-0 border-0 p-0"><legend className="mb-2 text-sm font-semibold text-ink">غذای روز</legend><FoodPicker foods={foods} value={selectedFood} onChange={setSelectedFood} /></fieldset><button className={buttonClass('primary', '')} disabled={submitting || !selectedFood || !menuCategory || refreshing || Boolean(catalogError)} type="submit">ثبت منو</button></fieldset></form></section></div>
</details>
)}
{(canAddSide || canAddDrink) && (
      <details className="open:z-30 relative min-w-0 overflow-visible rounded-xl border border-line bg-surface">
  <summary className="cursor-pointer border-b border-line bg-raised px-5 py-4 text-sm font-semibold text-ink hover:bg-active">افزودن گزینهٔ جانبی</summary>
<div className="p-3 pt-0"><section className="min-w-0 rounded-xl border border-line bg-surface p-[18px]"><h2 className="mt-0 mb-[15px] text-base">افزودن گزینهٔ جانبی</h2><form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={(event) => void createCatalogItem(event)}><fieldset disabled={submitting} className="contents"><label className="flex flex-col gap-2 mb-[17px] text-sm font-semibold text-ink !m-0">نوع گزینه<select className="min-h-[46px] w-full rounded-[9px] border border-line bg-surface px-[13px] py-[10px] text-ink" onChange={(event) => setKind(event.target.value === 'drinks' ? 'drinks' : 'sides')} value={selectedKind}>
      {canAddSide && <option value="sides">پیش‌غذا</option>}
      {canAddDrink && <option value="drinks">نوشیدنی</option>}
    </select></label><label className="flex flex-col gap-2 mb-[17px] text-sm font-semibold text-ink !m-0">نام<input className="min-h-[46px] w-full rounded-[9px] border border-line bg-surface px-[13px] py-[10px] text-ink" onChange={(event) => setItemName(event.target.value)} required value={itemName} /></label><label className="flex flex-col gap-2 mb-[17px] text-sm font-semibold text-ink !m-0 col-span-full">قیمت (تومان)<input className="min-h-[46px] w-full rounded-[9px] border border-line bg-surface px-[13px] py-[10px] text-ink" min={0} onChange={(event) => setItemPrice(event.target.value)} required type="number" value={itemPrice} /></label>
<div className="col-span-full grid min-w-0 gap-3 rounded-xl border border-line bg-raised p-3">
  <label
    htmlFor="new-catalog-item-image"
    className="text-sm font-semibold text-ink"
  >
    تصویر {selectedKind === 'sides' ? 'پیش‌غذا' : 'نوشیدنی'} (اختیاری)
  </label>

  <input
    ref={itemImageInputRef}
    id="new-catalog-item-image"
    type="file"
    accept="image/jpeg,image/png,image/webp"
    className="block w-full min-w-0 rounded-lg border border-line bg-surface p-2 text-sm text-ink file:me-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-accent-soft file:text-accent dark:file:bg-active dark:file:text-ink file:px-3 file:py-2"
    onChange={(event) => {
      const file = event.target.files?.[0] ?? null
      setItemImage(file)
      setItemImagePreview(file ? URL.createObjectURL(file) : null)
    }}
  />

  {itemImagePreview && (
    <div className="flex flex-wrap items-center gap-3">
      <img
        src={itemImagePreview}
        alt="پیش‌نمایش تصویر گزینه جانبی"
        className="h-28 w-28 rounded-xl border border-line bg-surface object-cover"
      />
      <button
        type="button"
        className="min-h-10 rounded-lg border border-line bg-surface px-4 text-sm"
        onClick={() => {
          setItemImage(null)
          setItemImagePreview(null)
          if (itemImageInputRef.current) {
            itemImageInputRef.current.value = ''
          }
        }}
      >
        حذف تصویر انتخاب‌شده
      </button>
    </div>
  )}

  <p className="m-0 text-xs text-muted">
    JPG، PNG یا WebP؛ بدون تصویر، عکس پیش‌فرض نمایش داده می‌شود.
  </p>
</div>

<button className={buttonClass('primary', 'col-span-full')} disabled={submitting} type="submit">
  {submitting ? 'در حال ذخیره…' : 'افزودن گزینه'}
</button></fieldset></form></section></div>
</details>
)}
      </div>
      </details>
)}
      <details className="open:z-30 relative group overflow-visible rounded-xl border border-line bg-surface">
        <summary className="cursor-pointer bg-accent-soft dark:bg-active px-5 py-5 text-base font-bold text-accent hover:bg-active">
          فهرست کاتالوگ
        </summary>
        <div className="grid gap-3 bg-raised p-4">
          <CatalogSummary foods={foods} sides={sides} drinks={drinks} />
      <CatalogInventory
        foods={foods}
        sides={sides}
        drinks={drinks}
        canEdit={{
          foods: hasPermission(user, 'food.change_food'),
          sides: hasPermission(user, 'food.change_side'),
          drinks: hasPermission(user, 'food.change_drink'),
        }}
        onChanged={async (message) => {
          if (!canUpdateUI()) return

          setEditNotice(message)
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }}
      />
        </div>
      </details>
      {(user.is_superuser || user.roles.includes('hrFood')) && (
        <>
          <HolidayManagement />
          <NotificationManagement isSuperAdmin={user.is_superuser} />
        </>
      )}
    </div>}
  </section>
}

function CatalogSummary({ foods, sides, drinks }: { foods: CatalogItem[]; sides: CatalogItem[]; drinks: CatalogItem[] }) {
  return (
    <section
      aria-label="کاتالوگ موجود"
      className="col-span-full flex min-w-0 items-center justify-between gap-[18px] rounded-xl border border-line bg-surface p-[18px] max-[680px]:col-auto max-[680px]:flex-col max-[680px]:items-start"
    >
      <h2 className="m-0 text-base">کاتالوگ موجود</h2>
      <div className="flex flex-wrap gap-[18px] text-[13px] text-muted max-[680px]:gap-3">
        <span>غذا <strong className="ms-[5px] text-ink">{foods.length}</strong></span>
        <span>پیش‌غذا <strong className="ms-[5px] text-ink">{sides.length}</strong></span>
        <span>نوشیدنی <strong className="ms-[5px] text-ink">{drinks.length}</strong></span>
      </div>
    </section>
  )
}
