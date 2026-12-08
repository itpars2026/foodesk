import type { CatalogItem } from '@/api/types'
import type { CatalogKind } from '@/features/catalog/types'
import type { useCatalogInventory } from '@/features/catalog/hooks/useCatalogInventory'

import CatalogInventoryItem from './CatalogInventoryItem'

type CatalogInventorySectionProps = Pick<
  ReturnType<typeof useCatalogInventory>,
  | 'normalizedQuery'
  | 'editing'
  | 'toggleEdit'
  | 'name'
  | 'setName'
  | 'price'
  | 'setPrice'
  | 'containerPrice'
  | 'setContainerPrice'
  | 'imagePreview'
  | 'selectImage'
  | 'saving'
  | 'busy'
  | 'save'
> & {
  kind: CatalogKind
  title: string
  items: CatalogItem[]
  canEdit: Record<CatalogKind, boolean>
}

export default function CatalogInventorySection({
  kind,
  title,
  items,
  canEdit,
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
}: CatalogInventorySectionProps) {
  const filtered = items.filter((item) =>
    item.name.toLocaleLowerCase().includes(normalizedQuery),
  )

  return (
<details  className="open:z-30 relative min-w-0 overflow-visible rounded-lg border border-line bg-surface">
              <summary className="cursor-pointer bg-raised px-4 py-4 text-sm font-semibold text-ink hover:bg-active">
                {title} ({filtered.length})
              </summary>
              <div className="px-3 pb-3">

              {filtered.length === 0 ? (
                <p className="text-sm text-muted">
                  موردی برای نمایش پیدا نشد.
                </p>
              ) : (
                <div className="grid gap-2">
                  {filtered.map((item) => (
  <CatalogInventoryItem
    key={`${kind}:${item.id}`}
    kind={kind}
    item={item}
    canEdit={canEdit}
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
              )}
              </div>
            </details>
  )
}
