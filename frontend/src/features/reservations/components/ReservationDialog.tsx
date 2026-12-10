import ReservationBuildingSelection from './ReservationBuildingSelection'
import ReservationActions from './ReservationActions'
import ReservationCatalog from './ReservationCatalog'
import { useReservationSubmission } from '@/features/reservations/hooks/useReservationSubmission'
import { useReservationDialogFocus } from '@/features/reservations/hooks/useReservationDialogFocus'
import { useReservationForm } from '@/features/reservations/hooks/useReservationForm'
import { calculateOrderTotal } from '@/features/reservations/orderDraft'
import { X } from 'lucide-react'

import type {
  CatalogItem,
  WeeklyMenu,
} from '@/api/types'
import { iconButtonClass } from '@/components/ui/buttonStyles'
import { formatDate } from '@/utils/date'
import { getApiMessage } from '@/utils/errors'
import {
  catalogForDate,
  pricingForDate,
} from '@/features/reservations/selection'
import type {
  MonthlyPricingByMonth,
} from '@/features/reservations/selection'

export default function ReservationDialog({
  menu,
  dayMenus,
  sides: baseSides,
  drinks: baseDrinks,
  monthlyPricing,
  weekStart,
  onPriceChanged,
  onClose,
}: {
  menu: WeeklyMenu
  dayMenus: WeeklyMenu[]
  sides: CatalogItem[]
  drinks: CatalogItem[]
  monthlyPricing: MonthlyPricingByMonth
  weekStart: string
  onPriceChanged: () => Promise<void>
  onClose: () => void
}) {
  const form = useReservationForm(menu, dayMenus)

  const {
    drafts,
    activeMenus,
  } = form

  function getMonthlyCatalog() {
    try {
      const pricing = pricingForDate(
        menu.date,
        monthlyPricing,
      )

      if (!pricing || pricing.pricing_status !== 'ready') {
        throw new Error('قیمت‌های ماهانه هنوز آماده نیستند.')
      }

      return {
        ...catalogForDate(
          menu.date,
          monthlyPricing,
          baseSides,
          baseDrinks,
        ),
        catalogError: '',
      }
    } catch (error) {
      return {
        sides: [],
        drinks: [],
        catalogError: getApiMessage(error),
      }
    }
  }

  const {
    sides,
    drinks,
    catalogError,
  } = getMonthlyCatalog()

  function getPricing() {
    try {
      if (catalogError) {
        throw new Error(catalogError)
      }

      if (activeMenus.some(option => option.date !== menu.date)) {
        throw new Error('تاریخ منوهای انتخاب‌شده یکسان نیست.')
      }

      return {
        ...calculateOrderTotal(
          activeMenus,
          drafts,
          sides,
          drinks,
        ),
        pricingError: '',
      }
    } catch (pricingError) {
      return {
        foodSubtotal: 0,
        total: 0,
        pricingError: getApiMessage(pricingError),
      }
    }
  }

  const {
    foodSubtotal,
    total,
    pricingError,
  } = getPricing()

  const submission = useReservationSubmission({
    menu,
    sides,
    drinks,
    weekStart,
    onPriceChanged,
    onClose,
    pricingError,
    form,
  })

  const {
    operationLock,
    saving,
    canceling,
    saved,
    cancelled,
    requestClose,
    save,
  } = submission

  const dialogRef = useReservationDialogFocus(onClose, operationLock)



  return (
    <div className="fixed inset-0 z-10 grid place-items-center overflow-hidden bg-[#10232b80] p-3 sm:p-5">
      <button
        type="button"
        aria-label="بستن پنجره رزرو با کلیک روی پس‌زمینه"
        className="absolute inset-0 h-full w-full cursor-default border-0 bg-transparent"
        onClick={requestClose} disabled={saving || canceling}
        tabIndex={-1}
      />
      <section aria-labelledby="reservation-dialog-title" aria-modal="true" className="relative z-10 flex w-full max-w-[480px] max-h-[calc(100dvh-16px)] sm:max-h-[min(90dvh,760px)] flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink p-[22px] shadow-[0_20px_70px_#09252d33] max-[680px]:max-h-[calc(100dvh-16px)] max-[680px]:self-center max-[680px]:rounded-t-2xl max-[680px]:rounded-b-[10px] max-[680px]:p-3 min-h-0" ref={dialogRef} tabIndex={-1} role="dialog">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line pb-[17px]">
          <div><p className="mt-0 mb-[3px] text-xs font-bold text-accent">{formatDate(menu.date)}</p><h2 className="m-0 text-xl" id="reservation-dialog-title">{saved ? 'رزرو ثبت شد' : cancelled ? 'رزرو لغو شد' : menu.food_name}</h2></div>
          <button aria-label="بستن" className={iconButtonClass} onClick={requestClose} disabled={saving || canceling} type="button"><X size={19} /></button>
        </div>
        {saved || cancelled ? <div className="rounded-[9px] border border-[#c9e5d7] bg-[#f0faf4] p-[14px] leading-[1.8] text-[#176441] dark:border-positive/40 dark:bg-raised dark:text-positive" role="status">{saved ? 'انتخابت برای این روز ثبت شد.' : 'رزرو این روز لغو شد و در سوابق باقی ماند.'}</div> : <form className="flex min-h-0 flex-1 flex-col overflow-hidden" onSubmit={save}>
  <div className="min-h-0 flex-1 space-y-[11px] overflow-y-auto overscroll-y-contain pt-4 pe-1">
          <ReservationCatalog
              menu={menu}
              dayMenus={dayMenus}
              sides={sides}
              drinks={drinks}
              form={form}
              saving={saving}
              canceling={canceling}
              foodSubtotal={foodSubtotal}
            />
            <ReservationBuildingSelection
              form={form}
              saving={saving}
              canceling={canceling}
            />
  </div>
  <ReservationActions
    menu={menu}
    form={form}
    submission={submission}
    total={total}
    pricingError={pricingError}
  />
</form>}
      </section>
    </div>
  )
}
