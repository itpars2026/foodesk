import {
  useCatalogInventory,
  type CatalogInventoryProps,
} from '@/features/catalog/hooks/useCatalogInventory'

import CatalogInventorySection from './CatalogInventorySection'

export default function CatalogInventory(
  props: CatalogInventoryProps,
) {
  const {
    query,
    setQuery,
    error,
    sections,
    normalizedQuery,
    editing,
    toggleEdit,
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
    save,
  } = useCatalogInventory(props)

  return (
    <section
      className="col-span-full min-w-0 rounded-xl border border-line bg-surface p-[18px]"
      aria-labelledby="inventory-title"
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="inventory-title" className="m-0 text-lg">
            مشخصات محصولات
          </h2>
          <p className="mt-2 text-xs text-muted">
            مشاهده، جست‌وجو و ویرایش آیتم‌های موجود
          </p>
        </div>
        <input
          aria-label="جست‌وجوی کاتالوگ"
          className="min-h-11 w-full max-w-[300px] rounded-lg border border-line px-3"
          placeholder="جست‌وجوی نام غذا یا گزینه..."
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {error && (
        <p role="alert" className="mb-3 text-sm text-negative">
          {error}
        </p>
      )}

      <div className="grid gap-6">
        {sections.map(({ kind, title, items }) => (
  <CatalogInventorySection
    key={kind}
    kind={kind}
    title={title}
    items={items}
    canEdit={props.canEdit}
  normalizedQuery={normalizedQuery}
  editing={editing}
  toggleEdit={toggleEdit}
  name={name}
  setName={setName}
  price={price}
  setPrice={setPrice}
  containerPrice={containerPrice}
  setContainerPrice={setContainerPrice}
  imagePreview={imagePreview}
  selectImage={selectImage}
  saving={saving}
  busy={busy}
  save={save}
  />
))}
      </div>
    </section>
  )
}
