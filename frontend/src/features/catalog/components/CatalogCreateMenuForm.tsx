import FoodPicker from '@/components/ui/FoodPicker'
import JalaliDatePicker from '@/components/ui/JalaliDatePicker'
import { buttonClass } from '@/components/ui/buttonStyles'

import type { useCatalogCreation } from '@/features/catalog/hooks/useCatalogCreation'

type CatalogCreateMenuFormProps = Pick<
  ReturnType<typeof useCatalogCreation>,
  | 'submitting'
  | 'menuDate'
  | 'setMenuDate'
  | 'menuCategory'
  | 'setMenuCategory'
  | 'categories'
  | 'foods'
  | 'selectedFood'
  | 'setSelectedFood'
  | 'refreshing'
  | 'catalogError'
  | 'createMenu'
>

export default function CatalogCreateMenuForm({
  submitting,
  menuDate,
  setMenuDate,
  menuCategory,
  setMenuCategory,
  categories,
  foods,
  selectedFood,
  setSelectedFood,
  refreshing,
  catalogError,
  createMenu,
}: CatalogCreateMenuFormProps) {
  return (
<details className="open:z-30 relative min-w-0 overflow-visible rounded-xl border border-line bg-surface">
  <summary className="cursor-pointer border-b border-line bg-raised px-5 py-4 text-sm font-semibold text-ink hover:bg-active">ثبت منوی روز</summary>
<div className="p-3 pt-0"><section className="min-w-0 rounded-xl border border-line bg-surface p-[18px]"><h2 className="mt-0 mb-[15px] text-base">ثبت منوی روز</h2><form className="grid gap-3" onSubmit={(event) => void createMenu(event)}><fieldset disabled={submitting} className="contents"><fieldset className="flex min-w-0 flex-col gap-2 !m-0 border-0 p-0"><legend className="mb-2 text-sm font-semibold text-ink">تاریخ</legend><JalaliDatePicker onChange={setMenuDate} required value={menuDate} /></fieldset><fieldset className="flex min-w-0 flex-col gap-2 !m-0 border-0 p-0"><legend className="mb-2 text-sm font-semibold text-ink">دسته منو</legend><select aria-label="دسته منو" required value={menuCategory} onChange={(event) => setMenuCategory(event.target.value)} className="min-h-[44px] rounded-lg border border-line bg-surface px-3 text-ink">{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></fieldset><fieldset className="flex min-w-0 flex-col gap-2 !m-0 border-0 p-0"><legend className="mb-2 text-sm font-semibold text-ink">غذای روز</legend><FoodPicker foods={foods} value={selectedFood} onChange={setSelectedFood} /></fieldset><button className={buttonClass('primary', '')} disabled={submitting || !selectedFood || !menuCategory || refreshing || Boolean(catalogError)} type="submit">ثبت منو</button></fieldset></form></section></div>
</details>
  )
}
