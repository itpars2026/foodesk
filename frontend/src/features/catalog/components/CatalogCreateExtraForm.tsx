import { buttonClass } from '@/components/ui/buttonStyles'

import type { useCatalogCreation } from '@/features/catalog/hooks/useCatalogCreation'

type CatalogCreateExtraFormProps = Pick<
  ReturnType<typeof useCatalogCreation>,
  | 'submitting'
  | 'selectedKind'
  | 'setKind'
  | 'canAddSide'
  | 'canAddDrink'
  | 'itemName'
  | 'setItemName'
  | 'itemPrice'
  | 'setItemPrice'
  | 'itemImagePreview'
  | 'itemImageInputRef'
  | 'selectItemImage'
  | 'clearItemImage'
  | 'createCatalogItem'
>

export default function CatalogCreateExtraForm({
  submitting,
  selectedKind,
  setKind,
  canAddSide,
  canAddDrink,
  itemName,
  setItemName,
  itemPrice,
  setItemPrice,
  itemImagePreview,
  itemImageInputRef,
  selectItemImage,
  clearItemImage,
  createCatalogItem,
}: CatalogCreateExtraFormProps) {
  return (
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
    onChange={(event) => selectItemImage(event.target.files?.[0] ?? null)}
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
        onClick={clearItemImage}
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
  )
}
