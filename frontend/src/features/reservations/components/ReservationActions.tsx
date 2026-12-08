import type { WeeklyMenu } from '@/api/types'
import { buttonClass } from '@/components/ui/buttonStyles'
import { formatMoney } from '@/utils/format'

import type {
  useReservationForm,
} from '@/features/reservations/hooks/useReservationForm'

import type {
  useReservationSubmission,
} from '@/features/reservations/hooks/useReservationSubmission'

type ActionsForm = Pick<
  ReturnType<typeof useReservationForm>,
  | 'activeMenus'
  | 'selectedMenus'
  | 'hasNewSelections'
  | 'buildingLoading'
  | 'buildingLoadError'
>

type ActionsSubmission = Pick<
  ReturnType<typeof useReservationSubmission>,
  | 'checkingPrices'
  | 'priceChanged'
  | 'saving'
  | 'canceling'
  | 'error'
  | 'cancelReservation'
>

type ReservationActionsProps = {
  menu: WeeklyMenu
  form: ActionsForm
  submission: ActionsSubmission
  total: number
  pricingError: string
}

export default function ReservationActions({
  menu,
  form,
  submission,
  total,
  pricingError,
}: ReservationActionsProps) {
  const {
    activeMenus,
    selectedMenus,
    hasNewSelections,
    buildingLoading,
    buildingLoadError,
  } = form

  const {
    checkingPrices,
    priceChanged,
    saving,
    canceling,
    error,
    cancelReservation,
  } = submission

  return (
<div className="z-10 shrink-0 space-y-2 border-t border-line bg-surface pt-2">
<div className="mt-1 flex justify-between gap-[10px] border-t border-line py-[11px] text-sm text-muted"><span>جمع این انتخاب</span><strong className="text-ink">{pricingError ? '—' : formatMoney(total)}</strong></div>
          {pricingError && (
            <p className="text-sm text-red-700" role="alert">
              {pricingError}
            </p>
          )}
          {error && <p className="mb-[15px] rounded-[9px] border border-[#f0c9cb] bg-[#fff4f4] px-[14px] py-3 text-sm leading-[1.7] text-[#8b242a] dark:border-negative/40 dark:bg-raised dark:text-negative" role="alert">{error}</p>}
          <button className={buttonClass('primary', 'w-full')} disabled={!activeMenus.length || Boolean(pricingError) || priceChanged || saving || canceling || buildingLoading || Boolean(buildingLoadError)} type="submit">{checkingPrices
  ? 'در حال بررسی قیمت‌ها…'
  : saving
  ? 'در حال ثبت…'
  : hasNewSelections
    ? selectedMenus.length === 1 ? 'ثبت رزرو' : `ثبت ${selectedMenus.length} غذا`
    : menu.reservation?.status === 'can'
      ? 'ثبت رزرو مجدد'
      : menu.reservation
        ? 'ذخیره'
        : 'ثبت رزرو'}</button>
          {menu.reservation?.status === 'res' && (
            <div className="flex justify-center">
              <button
                className={buttonClass('dangerQuiet')}
                disabled={saving || canceling}
                onClick={() => void cancelReservation()}
                type="button"
              >
                {canceling ? 'در حال لغو…' : 'لغو غذای این روز'}
              </button>
            </div>
          )}
          <p className="mt-px mb-0 text-center text-[11px] text-muted">مهلت رزرو و ویرایش تا ساعت ۱۰ صبح روز قبل است.</p>
  </div>
  )
}
