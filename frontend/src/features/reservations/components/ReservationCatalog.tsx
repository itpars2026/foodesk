import { useState } from 'react'

import type {
  CatalogItem,
  WeeklyMenu,
} from '@/api/types'

import type {
  useReservationForm,
} from '@/features/reservations/hooks/useReservationForm'

import CatalogMultiSelect from '@/components/ui/CatalogMultiSelect'
import ReservationFoodSelection from './ReservationFoodSelection'

type ReservationCatalogProps = {
  menu: WeeklyMenu
  dayMenus: WeeklyMenu[]
  sides: CatalogItem[]
  drinks: CatalogItem[]
  form: ReturnType<typeof useReservationForm>
  saving: boolean
  canceling: boolean
  foodSubtotal: number
}

export default function ReservationCatalog({
  menu,
  dayMenus,
  sides,
  drinks,
  form,
  saving,
  canceling,
  foodSubtotal,
}: ReservationCatalogProps) {
  const {
    activeMenus,
    activeMenu,
    setActiveMenuId,
    sideQuantities,
    setSideQuantities,
    drinkQuantities,
    setDrinkQuantities,
  } = form

  const [activeCatalogTab, setActiveCatalogTab] =
    useState<'food' | 'side' | 'drink'>('food')

  return (
<div className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface p-3">
            <div
              role="tablist"
              aria-label="انتخاب غذا و پیش‌غذا و نوشیدنی"
              className="mb-3 grid grid-cols-3 gap-1 rounded-lg bg-raised p-1"
            >
              <button
                type="button"
                role="tab"
                id="reservation-food-tab"
                aria-controls="reservation-catalog-panel"
                aria-selected={activeCatalogTab === 'food'}
                onClick={() => setActiveCatalogTab('food')}
                className={`min-h-10 rounded-md px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-accent ${activeCatalogTab === 'food' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'}`}
              >غذا</button>
              <button
                type="button"
                role="tab"
                id="reservation-side-tab"
                aria-controls="reservation-catalog-panel"
                aria-selected={activeCatalogTab === 'side'}
                onClick={() => setActiveCatalogTab('side')}
                className={`min-h-10 rounded-md px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
                  activeCatalogTab === 'side'
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-muted hover:text-ink'
                }`}
              >
                پیش‌غذا
                <span className="ms-1 text-xs">
                  ({Object.values(sideQuantities).filter((quantity) => quantity > 0).length})
                </span>
              </button>

              <button
                type="button"
                role="tab"
                id="reservation-drink-tab"
                aria-controls="reservation-catalog-panel"
                aria-selected={activeCatalogTab === 'drink'}
                onClick={() => setActiveCatalogTab('drink')}
                className={`min-h-10 rounded-md px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
                  activeCatalogTab === 'drink'
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-muted hover:text-ink'
                }`}
              >
                نوشیدنی
                <span className="ms-1 text-xs">
                  ({Object.values(drinkQuantities).filter((quantity) => quantity > 0).length})
                </span>
              </button>
            </div>

            <div
              id="reservation-catalog-panel"
              role="tabpanel"
              aria-labelledby={
                activeCatalogTab === 'food' ? 'reservation-food-tab' : activeCatalogTab === 'side' ? 'reservation-side-tab' : 'reservation-drink-tab'
              }
              className="min-w-0"
            >
              {activeMenus.length > 1 && (
                <label className="mb-3 grid gap-2 text-sm font-semibold text-ink">
                  <span>تنظیم اقلام برای غذا</span>
                  <select
                    className="min-h-10 rounded-lg border border-line bg-surface px-3 text-ink"
                    value={activeMenu?.id ?? ''}
                    disabled={saving || canceling}
                    onChange={event => {
                      setActiveMenuId(Number(event.target.value))
                    }}
                  >
                    {activeMenus.map(option => (
                      <option key={option.id} value={option.id}>
                        {option.category?.name ?? 'غذا'} — {option.food_name}
                      </option>
                    ))}
                  </select>
                  <span className="text-xs font-normal text-muted">
                    تعداد غذا و مخلفات هر رزرو مستقل است.
                  </span>
                </label>
              )}

              {activeCatalogTab === 'food' ? (
                <ReservationFoodSelection
                  menu={menu}
                  dayMenus={dayMenus}
                  form={form}
                  saving={saving}
                  canceling={canceling}
                  foodSubtotal={foodSubtotal}
                />
              ) : activeCatalogTab === 'side' ? (
                <CatalogMultiSelect
                  label="پیش‌غذا (اختیاری)"
                  items={sides}
                  quantities={sideQuantities}
                  onChange={setSideQuantities}
                  disabled={!activeMenu || saving || canceling}
                />
              ) : (
                <CatalogMultiSelect
                  label="نوشیدنی (اختیاری)"
                  items={drinks}
                  quantities={drinkQuantities}
                  onChange={setDrinkQuantities}
                  disabled={!activeMenu || saving || canceling}
                />
              )}
            </div>
          </div>
  )
}
