import type { CatalogItem } from '@/api/types'
import type { CatalogKind } from '@/features/catalog/types'
import type { useCatalogInventory } from '@/features/catalog/hooks/useCatalogInventory'

type CatalogEditFormProps = Pick<
  ReturnType<typeof useCatalogInventory>,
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
}

export default function CatalogEditForm({
  kind,
  item,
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
}: CatalogEditFormProps) {
  return (
<form
                            className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2"
                            onSubmit={(event) => {
                              event.preventDefault()
                              void save(kind, item.id)
                            }}
                          >
                            <fieldset disabled={busy} className="contents">
                            <label className="grid gap-2 text-sm">
                              نام
                              <input
                                className="min-h-11 rounded-lg border border-line px-3"
                                value={name}
                                required
                                onChange={(event) => setName(event.target.value)}
                              />
                            </label>

                            <label className="grid gap-2 text-sm">
                              قیمت (تومان)
                              <input
                                className="min-h-11 rounded-lg border border-line px-3"
                                type="number"
                                min={0}
                                required
                                value={price}
                                onChange={(event) => setPrice(event.target.value)}
                              />
                            </label>

                            {kind === 'foods' && (
                              <label className="grid gap-2 text-sm">
                                قیمت ظرف (تومان)
                                <input
                                  className="min-h-11 rounded-lg border border-line px-3"
                                  type="number"
                                  min={0}
                                  required
                                  value={containerPrice}
                                  onChange={(event) => setContainerPrice(event.target.value)}
                                />
                              </label>
                            )}

                            <div className="grid min-w-0 gap-3 rounded-xl border border-line bg-raised p-3 sm:col-span-2">
                                <span className="text-sm font-semibold text-ink">
                                  تصویر {kind === 'foods' ? 'غذا' : kind === 'sides' ? 'پیش‌غذا' : 'نوشیدنی'}
                                </span>

                                <div className="flex flex-wrap items-center gap-4">
                                  <img
                                    src={imagePreview || item.image_data.url}
                                    alt={`تصویر ${item.name}`}
                                    className="h-24 w-24 rounded-xl border border-line bg-surface object-cover"
                                  />

                                  <div className="min-w-0 flex-1">
                                    <label
                                      htmlFor={`catalog-image-${kind}-${item.id}`}
                                      className="mb-2 block text-sm text-ink"
                                    >
                                      انتخاب تصویر جدید
                                    </label>
                                    <input
                                      id={`catalog-image-${kind}-${item.id}`}
                                      type="file"
                                      accept="image/jpeg,image/png,image/webp"
                                      className="block w-full min-w-0 text-xs text-muted file:me-3 file:cursor-pointer file:rounded-lg file:border file:border-line file:bg-white dark:file:bg-active file:px-3 file:py-2 file:text-sm file:text-ink dark:file:text-ink"
                                      onChange={(event) => {
                                        const file = event.target.files?.[0] ?? null
                                        selectImage(file)
                                      }}
                                    />
                                    <p className="mb-0 mt-2 text-xs text-muted">
                                      اگر تصویری انتخاب نکنی، عکس قبلی حفظ می‌شود.
                                    </p>
                                  </div>
                                </div>
                              </div>

                            <div className="flex items-end">
                              <button
                                type="submit"
                                disabled={busy}
                                className="min-h-11 w-full rounded-lg bg-accent dark:text-[var(--accent-contrast)] px-4 text-sm font-semibold text-white disabled:opacity-50"
                              >
                                {saving ? 'در حال ذخیره…' : 'ذخیره تغییرات'}
                              </button>
                            </div>
                            </fieldset>
                          </form>
  )
}
