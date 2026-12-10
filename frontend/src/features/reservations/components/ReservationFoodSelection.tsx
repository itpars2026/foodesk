import type { WeeklyMenu } from '@/api/types'
import { formatMoney } from '@/utils/format'
import {
  isValidPrice,
  menuPricingMessage,
} from '@/features/reservations/selection'

import type {
  useReservationForm,
} from '@/features/reservations/hooks/useReservationForm'

type FoodSelectionForm = Pick<
  ReturnType<typeof useReservationForm>,
  | 'selectedMenuIds'
  | 'setSelectedMenuIds'
  | 'selectedMenus'
  | 'hasNewSelections'
  | 'activeMenu'
  | 'foodQuantity'
  | 'setFoodQuantity'
>

type ReservationFoodSelectionProps = {
  menu: WeeklyMenu
  dayMenus: WeeklyMenu[]
  form: FoodSelectionForm
  saving: boolean
  canceling: boolean
  foodSubtotal: number
}

export default function ReservationFoodSelection({
  menu,
  dayMenus,
  form,
  saving,
  canceling,
  foodSubtotal,
}: ReservationFoodSelectionProps) {
  const {
    selectedMenuIds,
    setSelectedMenuIds,
    selectedMenus,
    hasNewSelections,
    activeMenu,
    foodQuantity,
    setFoodQuantity,
  } = form

  return (
<div className="space-y-3">

                  {/* Dynamic multi-food selection */}
                  <div
                    className="grid gap-2"
                    role="group"
                    aria-label="انتخاب غذاهای روز"
                  >
                    {dayMenus.map((option) => {
                      const existing = Boolean(option.reservation)
                      const selected = existing
                        ? option.reservation?.status === 'res'
                        : selectedMenuIds.includes(option.id)

                      const disabled =
                        saving ||
                        canceling ||
                        existing ||
                        !option.can_reserve ||
                        Boolean(menuPricingMessage(option))

                      return (
                        <label
                          key={option.id}
                          className={`flex items-start gap-3 rounded-xl border p-3 ${
                            selected
                              ? 'border-[#EF816E] bg-[#FCE8E3] dark:bg-[#EF816E]/20'
                              : 'border-line bg-surface'
                          } ${
                            disabled
                              ? 'cursor-not-allowed'
                              : 'cursor-pointer hover:border-[#EF816E]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={selected}
                            disabled={disabled}
                            onChange={(event) => {
                              setSelectedMenuIds((previous) =>
                                event.target.checked
                                  ? previous.includes(option.id)
                                    ? previous
                                    : [...previous, option.id]
                                  : previous.filter((id) => id !== option.id),
                              )
                            }}
                            aria-label={`انتخاب ${option.category?.name ?? 'غذا'}: ${option.food_name}`}
                            className="mt-1 h-4 w-4 shrink-0 accent-[#C95443]"
                          />

                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-muted">
                                {option.category?.name ?? 'غذا'}
                              </span>

                              {option.reservation?.status === 'res' && (
                                <span className="text-xs text-positive">
                                  قبلاً رزرو شده
                                </span>
                              )}

                              {option.reservation?.status === 'can' && (
                                <span className="text-xs text-muted">
                                  رزرو لغوشده
                                </span>
                              )}

                              {!existing && !option.can_reserve && (
                                <span className="text-xs text-muted">
                                  غیرقابل رزرو
                                </span>
                              )}
                            </span>

                            <span className="mt-2 flex flex-wrap items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-ink">
                                {option.food_name}
                              </span>

                              <span className="text-xs font-semibold text-ink">
                                {isValidPrice(option.food_price) && !menuPricingMessage(option)
                                  ? formatMoney(option.food_price)
                                  : menuPricingMessage(option)}
                              </span>
                            </span>
                          </span>
                        </label>
                      )
                    })}

                    <p className="m-0 text-xs text-muted">
                      {hasNewSelections
                        ? `${selectedMenus.length} غذای جدید انتخاب شده است.`
                        : menu.reservation
                          ? 'رزرو فعلی قابل ویرایش است.'
                          : 'حداقل یک غذا انتخاب کنید.'}
                    </p>

                    {menu.reservation && hasNewSelections && (
                      <p className="m-0 text-xs text-muted">
                        فقط غذاهای جدید ثبت می‌شوند.
                        رزرو قبلی تغییری نمی‌کند.
                      </p>
                    )}
                  </div>

                  <div className="grid min-w-0 grid-cols-2 items-center gap-3">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">
                تعداد غذا
              </span>

              <div
                role="group"
                aria-label="تعداد غذا"
                className="flex shrink-0 items-center gap-1"
              >
                <button
                  type="button"
                  aria-label="کاهش تعداد غذا"
                  disabled={!activeMenu || saving || canceling || foodQuantity <= 1}
                  onClick={() => setFoodQuantity(Math.max(1, foodQuantity - 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-line bg-surface text-ink disabled:opacity-40"
                >
                  −
                </button>

                <output
                  aria-label="تعداد غذای انتخاب‌شده"
                  className="min-w-5 text-center text-sm font-semibold tabular-nums text-ink"
                >
                  {foodQuantity}
                </output>

                <button
                  type="button"
                  aria-label="افزایش تعداد غذا"
                  disabled={!activeMenu || saving || canceling || foodQuantity >= 99}
                  onClick={() => setFoodQuantity(Math.min(99, foodQuantity + 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-line bg-surface text-ink disabled:opacity-40"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">
                قیمت غذا
              </span>

              <strong className="text-sm font-semibold text-ink">
                {activeMenu
                  ? isValidPrice(activeMenu.food_price) && !menuPricingMessage(activeMenu)
                    ? formatMoney(activeMenu.food_price)
                    : menuPricingMessage(activeMenu)
                  : '—'}
              </strong>
            </div>
          </div>
<p className="m-0 text-sm text-muted">{hasNewSelections
  ? selectedMenus.map((option) => option.food_name).join('، ')
  : menu.food_name}
  — {formatMoney(foodSubtotal)}</p></div>
  )
}
