import type { CatalogItem } from '@/api/types'
import type { CatalogKind, FoodItem } from '@/features/catalog/types'
import type { useCatalogInventory } from '@/features/catalog/hooks/useCatalogInventory'
import { formatMoney } from '@/utils/format'

import CatalogEditForm from './CatalogEditForm'

type CatalogInventoryItemProps = Pick<
  ReturnType<typeof useCatalogInventory>,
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
  item: CatalogItem
  canEdit: Record<CatalogKind, boolean>
}

export default function CatalogInventoryItem({
  kind,
  item,
  canEdit,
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
}: CatalogInventoryItemProps) {
  const key = `${kind}:${item.id}`
  const isEditing = editing === key
  const food = kind === 'foods'
    ? item as FoodItem
    : null

  return (
<div

                        className="rounded-lg border border-line p-3"
                      >

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <strong className="text-sm">{item.name}</strong>
                            <p className="mt-1 mb-0 text-xs text-muted">
                              قیمت: {formatMoney(item.price)}
                              {food && (
                                <>
                                  {' · '}ظرف: {formatMoney(food.container_price)}
                                  {' · '}مجموع: {formatMoney(food.total_price)}
                                </>
                              )}
                            </p>
                          </div>

                          {canEdit[kind] && (
                          <button
                            type="button"
                            className="min-h-10 rounded-lg border border-line px-4 text-sm"
                            disabled={busy}
                            onClick={() => toggleEdit(kind, item)}
                          >
                            {isEditing ? 'انصراف' : 'ویرایش'}
                          </button>
                          )}
                        </div>

                        {isEditing && canEdit[kind] && (
                          <CatalogEditForm
  kind={kind}
  item={item}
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
                        )}
                      </div>
  )
}
