import type { ReservationItem } from '@/api/types'
import { formatMoney, formatNumber } from '@/utils/format'

import { historicalProducts } from '@/features/history/selectors'

const dateTimeFormatter = new Intl.DateTimeFormat('fa-IR', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

export default function HistoryReservationVersion({
  item,
}: {
  item: ReservationItem
}) {
  const sides = historicalProducts(item, 'side')
  const drinks = historicalProducts(item, 'drink')

  return (
    <li className="min-w-0 border-t border-line py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <time className="text-xs text-muted">
            {dateTimeFormatter.format(new Date(item.datetime_created))}
          </time>
          <span className={
            item.is_cancelled
              ? 'text-xs font-semibold text-negative'
              : 'text-xs font-semibold text-positive'
          }>
            {item.is_cancelled ? 'لغو رزرو' : 'نسخه ثبت‌شده'}
          </span>
        </div>
        <strong className="text-sm text-ink">
          {formatMoney(item.total_price)}
        </strong>
      </div>

      {item.is_cancelled ? (
        <div className="mt-3 rounded-xl bg-raised p-3 text-xs text-muted">
          این نسخه، رویداد لغو رزرو است و مبلغ قابل پرداخت ندارد.
          جزئیات سفارش قبلی در نسخه‌های پیشین حفظ شده‌اند.
        </div>
      ) : (
        <div className="mt-3 grid gap-3 rounded-xl bg-raised p-3 text-xs">
        {!item.is_current && (
          <>
        <div className="flex flex-wrap justify-between gap-2">
          <span className="text-muted">ساختمان تحویل</span>
          <strong className="text-ink">
            {item.building_number_snapshot
              ? `ساختمان ${item.building_number_snapshot}`
              : item.building != null
                ? `ساختمان ${item.building}`
                : 'ثبت نشده'}
          </strong>
        </div>

        <div className="flex flex-wrap justify-between gap-2">
          <span className="text-muted">
            غذای اصلی × {formatNumber(item.food_quantity)}
          </span>
          <strong className="text-ink">
            {formatMoney(item.food_price * item.food_quantity)}
          </strong>
        </div>

          </>
        )}

        {sides.length > 0 && (
          <div className="grid gap-2 border-t border-line pt-3">
            <strong className="text-ink">پیش‌غذاها</strong>
            {sides.map((side, index) => (
              <div
                className="flex flex-wrap justify-between gap-2"
                key={`side-${index}`}
              >
                <span className="text-muted">
                  {side.name} × {formatNumber(side.quantity)}
                  <span className="ms-2 opacity-75">
                    ({formatMoney(side.unitPrice)} هر واحد)
                  </span>
                </span>
                <strong className="text-ink">
                  {formatMoney(side.totalPrice)}
                </strong>
              </div>
            ))}
          </div>
        )}

        {drinks.length > 0 && (
          <div className="grid gap-2 border-t border-line pt-3">
            <strong className="text-ink">نوشیدنی‌ها</strong>
            {drinks.map((drink, index) => (
              <div
                className="flex flex-wrap justify-between gap-2"
                key={`drink-${index}`}
              >
                <span className="text-muted">
                  {drink.name} × {formatNumber(drink.quantity)}
                  <span className="ms-2 opacity-75">
                    ({formatMoney(drink.unitPrice)} هر واحد)
                  </span>
                </span>
                <strong className="text-ink">
                  {formatMoney(drink.totalPrice)}
                </strong>
              </div>
            ))}
          </div>
        )}

        {sides.length === 0 && drinks.length === 0 && (
          <p className="m-0 border-t border-line pt-3 text-muted">
            بدون پیش‌غذا و نوشیدنی
          </p>
        )}
        </div>
      )}
    </li>
  )
}
