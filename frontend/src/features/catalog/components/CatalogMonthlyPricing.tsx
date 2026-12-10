import { useState } from 'react'
import { Camera, ImagePlus } from 'lucide-react'
import { useImagePreview } from '@/hooks/useImagePreview'
import { useQuery } from '@tanstack/react-query'

import type { CatalogItem, User } from '@/api/types'
import { hasPermission } from '@/app/permissions'
import { useSessionLifecycle } from '@/hooks/useSessionLifecycle'
import { getApiMessage } from '@/utils/errors'
import { formatMoney } from '@/utils/format'

import { monthlyPricingQueries } from '../queries'
import { useCatalogMutations } from '../mutations'
import { useCatalogMutationLock } from '../hooks/useCatalogMutationLock'

import type {
  CatalogKind,
  PricingPeriodDetail,
  PricingPeriodUpdateInput,
  PricingPeriodActionInput,
} from '../types'

const months = [
  'فروردین', 'اردیبهشت', 'خرداد',
  'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر',
  'دی', 'بهمن', 'اسفند',
]

const kinds = [
  ['foods', 'غذاها'],
  ['sides', 'پیش‌غذاها'],
  ['drinks', 'نوشیدنی‌ها'],
] as const

const buttonClass =
  'min-h-11 w-full rounded-lg border border-line px-4 py-2 text-sm disabled:opacity-50 sm:min-h-9 sm:w-auto!'

const primaryClass =
  'min-h-11 w-full rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white disabled:opacity-50 sm:min-h-9 sm:w-auto!'

const coralClass =
  'min-h-11 w-full rounded-lg bg-coral px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50 sm:min-h-9 sm:w-auto!'

const inputClass =
  'min-h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-sm'

type Props = {
  user: User
  foods: CatalogItem[]
  sides: CatalogItem[]
  drinks: CatalogItem[]
}

type Product = {
  id: number
  name: string
  imageUrl: string | null
  price: number | null
  container: number | null
}

type Editor = {
  periodId: number
  kind: CatalogKind
  product: Product
  price: string
  container: string
}

function currentJalaliMonth() {
  const parts = new Intl.DateTimeFormat(
    'en-US-u-ca-persian-nu-latn',
    {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: 'numeric',
    },
  ).formatToParts(new Date())

  return {
    year: Number(parts.find(p => p.type === 'year')?.value),
    month: Number(parts.find(p => p.type === 'month')?.value),
  }
}

function productsForPeriod(
  detail: PricingPeriodDetail,
  kind: CatalogKind,
  catalog: CatalogItem[],
): Product[] {
  const catalogById = new Map(
    catalog.map(item => [item.id, item]),
  )

  const prices = kind === 'foods'
    ? detail.foods.map(item => ({
        id: item.food_id,
        price: item.price,
        container: item.container_price,
      }))
    : kind === 'sides'
      ? detail.sides.map(item => ({
          id: item.side_id,
          price: item.price,
          container: null,
        }))
      : detail.drinks.map(item => ({
          id: item.drink_id,
          price: item.price,
          container: null,
        }))

  const result: Product[] = prices.map(item => ({
    ...item,
    name: catalogById.get(item.id)?.name ?? `محصول ${item.id}`,
    imageUrl: catalogById.get(item.id)?.image_data.url ?? null,
  }))

  const pricedIds = new Set(prices.map(item => item.id))

  for (const item of catalog) {
    if (!pricedIds.has(item.id)) {
      result.push({
        id: item.id,
        name: item.name,
        imageUrl: item.image_data.url,
        price: null,
        container: null,
      })
    }
  }

  return result.sort((a, b) =>
    a.name.localeCompare(b.name, 'fa'),
  )
}

export default function CatalogMonthlyPricing(props: Props) {
  const { user } = props

  const [selected, setSelected] = useState(currentJalaliMonth)
  const [kind, setKind] = useState<CatalogKind>('foods')
  const [search, setSearch] = useState('')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [confirmation, setConfirmation] =
    useState<'lock' | 'unlock' | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [imageEditor, setImageEditor] = useState<{
    kind: CatalogKind
    product: Product
  } | null>(null)

  const imageSelection = useImagePreview()

  const canEditImage = (productKind: CatalogKind) =>
    hasPermission(
      user,
      productKind === 'foods'
        ? 'food.change_food'
        : productKind === 'sides'
          ? 'food.change_side'
          : 'food.change_drink',
    )

  const canManage = hasPermission(
    user, 'food.manage_monthly_pricing',
  )

  const canLock = hasPermission(
    user, 'food.lock_monthly_pricing',
  )

  const periods = useQuery(monthlyPricingQueries.list())

  const period = periods.data?.find(item =>
    item.jalali_year === selected.year &&
    item.jalali_month === selected.month,
  )

  const detail = useQuery(
    monthlyPricingQueries.detail(period?.id ?? 0),
  )

  const mutations = useCatalogMutations()
  const lock = useCatalogMutationLock()
  const { canUpdateUI } = useSessionLifecycle()

  const busy = lock.busy

  const data = detail.data

  const editable = Boolean(
    canManage &&
    data &&
    !data.is_locked &&
    !data.has_reservations,
  )

  const ready =
    !periods.isFetching &&
    !detail.isFetching &&
    !periods.isError &&
    !detail.isError

  const years = [...new Set([
    selected.year,
    currentJalaliMonth().year,
    currentJalaliMonth().year + 1,
    ...(periods.data ?? []).map(item => item.jalali_year),
  ])].sort((a, b) => a - b)

  const products = data
    ? productsForPeriod(data, kind, props[kind])
        .filter(item => item.name.toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase()))
    : []

  function resetEditor() {
    setImageEditor(null)
    imageSelection.clearImage()
    setEditor(null)
    setConfirmation(null)
    setReason('')
    setError('')
    setNotice('')
  }

  async function execute(
    operation: () => Promise<unknown>,
    success: string,
  ) {
    if (!canUpdateUI() || busy || !lock.acquire()) return

    setError('')
    setNotice('')

    try {
      await operation()

      if (!canUpdateUI()) return

      setEditor(null)
      setConfirmation(null)
      setReason('')
      setNotice(success)
    } catch (err) {
      if (canUpdateUI()) {
        setError(getApiMessage(err))
      }
    } finally {
      lock.release()
    }
  }

  async function saveImage() {
    if (
      !imageEditor ||
      !imageSelection.file ||
      !canEditImage(imageEditor.kind) ||
      !canUpdateUI() ||
      busy
    ) return

    const target = imageEditor

    const body = new FormData()
    body.append('image', imageSelection.file)

    if (!lock.acquire()) return

    setError('')
    setNotice('')

    try {
      await mutations.update.mutateAsync({
        kind: target.kind,
        id: target.product.id,
        body,
      })

      if (!canUpdateUI()) return

      imageSelection.clearImage()
      setImageEditor(null)
      setNotice(`تصویر ${target.product.name} ذخیره شد.`)
    } catch (err) {
      if (canUpdateUI()) {
        setError(getApiMessage(err))
      }
    } finally {
      lock.release()
    }
  }

  async function savePrice() {
    if (
      !editor ||
      !data ||
      !editable ||
      !ready ||
      editor.periodId !== data.id ||
      editor.kind !== kind
    ) return

    const price = Number(editor.price)
    const container = Number(editor.container)

    if (
      !editor.price.trim() ||
      !Number.isSafeInteger(price) ||
      price < 0 ||
      (kind === 'foods' && (
        !editor.container.trim() ||
        !Number.isSafeInteger(container) ||
        container < 0 ||
        !Number.isSafeInteger(price + container)
      ))
    ) {
      setError('قیمت‌ها باید عدد صحیح و غیرمنفی باشند.')
      return
    }

    const id = editor.product.id

    const prices: PricingPeriodUpdateInput =
      kind === 'foods'
        ? {
            foods: [{
              food_id: id,
              price,
              container_price: container,
            }],
          }
        : kind === 'sides'
          ? { sides: [{ side_id: id, price }] }
          : { drinks: [{ drink_id: id, price }] }

    await execute(
      () => mutations.updateMonthlyPrices.mutateAsync({
        periodId: data.id,
        prices,
      }),
      `قیمت ${editor.product.name} ذخیره شد.`,
    )
  }

  async function periodAction(
    action: PricingPeriodActionInput['action'],
  ) {
    if (!data || !ready || editor || imageEditor) return

    if (action === 'lock' && (
      !canLock ||
      data.is_locked ||
      data.has_reservations ||
      confirmation !== 'lock'
    )) return

    if (action === 'unlock' && (
      !user.is_superuser ||
      !data.is_locked ||
      data.has_reservations ||
      confirmation !== 'unlock' ||
      !reason.trim() ||
      reason.trim().length > 2000
    )) return

    if (
      (action === 'copy-catalog' || action === 'copy-previous') &&
      (!editable ||
        data.foods.length ||
        data.sides.length ||
        data.drinks.length)
    ) return

    const input: PricingPeriodActionInput =
      action === 'unlock'
        ? {
            periodId: data.id,
            action,
            reason: reason.trim(),
          }
        : { periodId: data.id, action }

    await execute(
      () => mutations.pricingPeriodAction.mutateAsync(input),
      action === 'lock'
        ? 'قیمت‌های ماه با موفقیت نهایی شدند.'
        : action === 'unlock'
          ? 'قفل دوره باز شد.'
          : 'قیمت‌ها با موفقیت کپی شدند.',
    )
  }

  const emptyPeriod = data &&
    !data.foods.length &&
    !data.sides.length &&
    !data.drinks.length

  return (
    <section
      aria-label="قیمت‌گذاری ماهانه"
      className="grid min-w-0 gap-4 rounded-xl bg-surface p-3 sm:p-4"
    >
      <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
        <label className="grid min-w-0 gap-1 text-xs">
          سال
          <select
            className={inputClass}
            value={selected.year}
            disabled={busy}
            onChange={event => {
              resetEditor()
              setSelected(old => ({
                ...old,
                year: Number(event.target.value),
              }))
            }}
          >
            {years.map(year => (
              <option key={year} value={year}>
                {year.toLocaleString('fa-IR')}
              </option>
            ))}
          </select>
        </label>

        <label className="grid min-w-0 gap-1 text-xs">
          ماه
          <select
            className={inputClass}
            value={selected.month}
            disabled={busy}
            onChange={event => {
              resetEditor()
              setSelected(old => ({
                ...old,
                month: Number(event.target.value),
              }))
            }}
          >
            {months.map((month, index) => (
              <option key={month} value={index + 1}>
                {month}
              </option>
            ))}
          </select>
        </label>
      </div>

      {(periods.isFetching || detail.isFetching) && (
        <p role="status" className="text-sm text-muted">
          در حال دریافت قیمت‌ها...
        </p>
      )}

      {(periods.isError || detail.isError) && (
        <div role="alert" className="grid gap-2 text-sm text-negative">
          <p>دریافت اطلاعات قیمت‌گذاری ناموفق بود.</p>
          <button
            type="button"
            className={buttonClass}
            onClick={() => {
              void periods.refetch()
              if (period) void detail.refetch()
            }}
          >
            تلاش مجدد
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="break-words text-sm text-negative">
          {error}
        </p>
      )}

      {notice && (
        <p role="status" className="text-sm font-bold text-accent">
          {notice}
        </p>
      )}

      {ready && periods.isSuccess && !period && (
        <div className="grid gap-3 rounded-lg bg-raised p-4 text-sm">
          <p>برای این ماه دوره قیمت‌گذاری تعریف نشده است.</p>

          {canManage && (
            <div className="flex justify-center">
              <button
                type="button"
                disabled={busy}
                className={primaryClass}
                onClick={() => void execute(
                  () => mutations.createPricingPeriod.mutateAsync(selected),
                  'دوره قیمت‌گذاری ایجاد شد.',
                )}
              >
                ایجاد دوره
              </button>
            </div>
          )}
        </div>
      )}

      {data && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-raised p-3">
            <div>
              <p className="text-sm font-bold">
                {months[data.jalali_month - 1]}
                {' '}
                {data.jalali_year.toLocaleString('fa-IR')}
              </p>
              <p className="mt-1 text-xs text-muted">
                {data.is_locked
                  ? 'قیمت‌های ماه نهایی شده‌اند.'
                  : 'در انتظار نهایی‌سازی قیمت‌ها'}
              </p>
            </div>

            <span className="rounded-md border border-line px-3 py-1 text-xs font-bold text-accent">
              {data.is_locked ? 'قفل‌شده' : 'پیش‌نویس'}
            </span>
          </div>

          {editable && emptyPeriod && (
            <div className="grid gap-2 sm:flex sm:justify-center">
              <button
                type="button"
                disabled={busy || !ready}
                className={buttonClass}
                onClick={() => void periodAction('copy-catalog')}
              >
                کپی قیمت‌های پایه
              </button>
              <button
                type="button"
                disabled={busy || !ready}
                className={buttonClass}
                onClick={() => void periodAction('copy-previous')}
              >
                کپی ماه قبل
              </button>
            </div>
          )}

          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="group"
            aria-label="نوع محصول"
            className="grid w-full grid-cols-3 gap-1 rounded-lg border border-line p-1 sm:w-fit sm:justify-self-start"
          >
            {kinds.map(([value, label]) => (
              <button
                key={value}
                type="button"
                disabled={busy}
                aria-pressed={kind === value}
                onClick={() => {
                  resetEditor()
                  setKind(value)
                }}
                className={`min-h-11 rounded-md px-2 text-xs font-bold sm:min-h-9 sm:px-5 sm:text-sm ${
                  kind === value
                    ? 'bg-accent text-white'
                    : 'text-ink hover:bg-active'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            aria-label="جست‌وجوی محصولات ماهانه"
            className={`${inputClass} sm:max-w-[280px]`}
            placeholder="جست‌وجوی محصول..."
            value={search}
            onChange={event => setSearch(event.target.value)}
          />
          </div>

          <div className="grid min-w-0 gap-2">
            {products.length === 0 && (
              <p className="text-sm text-muted">
                محصولی برای نمایش وجود ندارد.
              </p>
            )}

            {products.map(item => {
              const editing = editor?.product.id === item.id

              return (
                <article
                  key={`${kind}:${item.id}`}
                  className="min-w-0 rounded-lg border border-line p-3"
                >
                  <div className="flex flex-nowrap items-center justify-between gap-3">
                    <div className="relative shrink-0">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          loading="lazy"
                          decoding="async"
                          className="h-14 w-14 rounded-lg border border-line bg-raised object-cover sm:h-20 sm:w-20"
                        />
                      ) : (
                        <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-line bg-raised sm:h-20 sm:w-20">
                          <ImagePlus size={22} />
                        </div>
                      )}

                      {canEditImage(kind) && props[kind].some(
                        product => product.id === item.id
                      ) && (
                        <button
                          type="button"
                          aria-label={`تغییر تصویر ${item.name}`}
                          title="تغییر تصویر محصول"
                          disabled={busy}
                          className="absolute -bottom-1 -left-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-surface bg-accent text-[var(--accent-contrast)] shadow-sm disabled:opacity-50"
                          onClick={() => {
                            const wasOpen =
                              imageEditor?.kind === kind &&
                              imageEditor.product.id === item.id

                            resetEditor()

                            if (!wasOpen) {
                              setImageEditor({
                                kind,
                                product: item,
                              })
                            }
                          }}
                        >
                          <Camera size={16} aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-bold">
                        {item.name}
                      </p>

                      {item.price === null ? (
                        <p className="mt-1 text-xs text-negative">
                          قیمت این ماه تعیین نشده است.
                        </p>
                      ) : (
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-2 text-xs text-muted">
                          <span>
                            قیمت: {formatMoney(item.price)}
                          </span>

                          {kind === 'foods' && item.container !== null && (
                            <>
                              <span>
                                ظرف: {formatMoney(item.container)}
                              </span>
                              <span className="font-bold text-ink">
                                مجموع: {formatMoney(item.price + item.container)}
                              </span>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {editable && (
                      <button
                        type="button"
                        className={`${buttonClass} w-auto! shrink-0 whitespace-nowrap px-3 text-xs sm:text-sm`}
                        disabled={busy || !ready}
                        onClick={() => {
                          resetEditor()

                          if (!editing) {
                            setEditor({
                              periodId: data.id,
                              kind,
                              product: item,
                              price: String(item.price ?? ''),
                              container: String(item.container ?? ''),
                            })
                          }
                        }}
                      >
                        {editing
                          ? 'انصراف'
                          : item.price === null
                            ? 'تعیین قیمت'
                            : 'ویرایش قیمت'}
                      </button>
                    )}
                  </div>

                  {imageEditor?.kind === kind &&
                    imageEditor.product.id === item.id &&
                    canEditImage(kind) && (
                    <form
                      className="mt-3 grid gap-3 border-t border-line pt-3"
                      onSubmit={event => {
                        event.preventDefault()
                        void saveImage()
                      }}
                    >
                      <p className="text-sm font-bold">
                        تغییر تصویر محصول
                      </p>

                      <div className="flex min-w-0 flex-wrap items-center gap-3">
                        {(imageSelection.preview || item.imageUrl) && (
                          <img
                            src={imageSelection.preview || item.imageUrl || ''}
                            alt={`پیش‌نمایش ${item.name}`}
                            className="h-24 w-24 shrink-0 rounded-xl border border-line bg-raised object-cover"
                          />
                        )}

                        <label className="grid min-w-0 flex-1 gap-2 text-sm">
                          انتخاب تصویر جدید

                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={busy}
                            className="block w-full min-w-0 text-xs text-muted file:me-2 file:rounded-lg file:border file:border-line file:bg-raised file:px-3 file:py-2 file:text-ink"
                            onChange={event => {
                              const file = event.target.files?.[0] ?? null

                              setError('')

                              if (
                                file &&
                                ![
                                  'image/jpeg',
                                  'image/png',
                                  'image/webp',
                                ].includes(file.type)
                              ) {
                                imageSelection.clearImage()
                                event.target.value = ''
                                setError('فرمت تصویر مجاز نیست.')
                                return
                              }

                              imageSelection.selectImage(file)
                            }}
                          />
                        </label>
                      </div>

                      <p className="text-xs leading-6 text-muted">
                        تغییر تصویر مستقل از قیمت‌گذاری ماهانه است.
                      </p>

                      <div className="flex flex-nowrap items-center justify-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          className={`${buttonClass} w-auto!`}
                          onClick={resetEditor}
                        >
                          انصراف
                        </button>

                        <button
                          type="submit"
                          disabled={busy || !imageSelection.file}
                          className={`${primaryClass} w-auto!`}
                        >
                          ذخیره تصویر
                        </button>
                      </div>
                    </form>
                  )}

                  {editing && editor && editable && (
                    <form
                      className="mt-3 grid gap-3 border-t border-line pt-3"
                      onSubmit={event => {
                        event.preventDefault()
                        void savePrice()
                      }}
                    >
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="grid gap-1 text-xs">
                          قیمت (تومان)
                          <input
                            required
                            type="number"
                            min={0}
                            step={1}
                            max={Number.MAX_SAFE_INTEGER}
                            className={inputClass}
                            disabled={busy}
                            value={editor.price}
                            onChange={event => setEditor({
                              ...editor,
                              price: event.target.value,
                            })}
                          />
                        </label>

                        {kind === 'foods' && (
                          <label className="grid gap-1 text-xs">
                            قیمت ظرف (تومان)
                            <input
                              required
                              type="number"
                              min={0}
                              step={1}
                              max={Number.MAX_SAFE_INTEGER}
                              className={inputClass}
                              disabled={busy}
                              value={editor.container}
                              onChange={event => setEditor({
                                ...editor,
                                container: event.target.value,
                              })}
                            />
                          </label>
                        )}
                      </div>

                      <div className="flex justify-center">
                        <button
                          type="submit"
                          disabled={busy || !ready}
                          className={primaryClass}
                        >
                          ذخیره همین محصول
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              )
            })}
          </div>

          {!data.is_locked && !data.has_reservations && canLock && (
            <div className="flex justify-center border-t border-line pt-4">
              <button
                type="button"
                disabled={busy || !ready || !!editor || !!imageEditor || !data.foods.length}
                className={primaryClass}
                onClick={() => setConfirmation('lock')}
              >
                نهایی‌سازی قیمت‌های ماه
              </button>
            </div>
          )}

          {data.is_locked && user.is_superuser && !data.has_reservations && (
            <div className="flex justify-center">
              <button
                type="button"
                className={buttonClass}
                disabled={busy || !ready}
                onClick={() => setConfirmation('unlock')}
              >
                بازکردن قفل دوره
              </button>
            </div>
          )}

          {confirmation && (
            <div className="grid gap-3 rounded-lg border border-line bg-raised p-3">
              <p className="text-sm font-bold">
                {confirmation === 'lock'
                  ? 'تأیید نهایی قیمت‌های ماه'
                  : 'تأیید بازکردن قفل دوره'}
              </p>

              <p className="text-xs leading-6 text-muted">
                {confirmation === 'lock'
                  ? 'پس از نهایی‌سازی، قیمت‌ها قابل ویرایش نیستند و امکان رزرو مطابق مهلت مجاز فعال می‌شود.'
                  : 'برای بازکردن قفل، ثبت دلیل الزامی است.'}
              </p>

              {confirmation === 'unlock' && (
                <textarea
                  aria-label="دلیل بازکردن قفل"
                  className={`${inputClass} min-h-24 py-2`}
                  maxLength={2000}
                  disabled={busy}
                  value={reason}
                  onChange={event => setReason(event.target.value)}
                />
              )}

              <div className="flex flex-nowrap items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className={`${buttonClass} w-auto! min-w-20 shrink-0`}
                  onClick={() => {
                    setConfirmation(null)
                    setReason('')
                  }}
                >
                  انصراف
                </button>

                <button
                  type="button"
                  disabled={
                    busy ||
                    !ready ||
                    (confirmation === 'unlock' && !reason.trim())
                  }
                  className={
                    `${confirmation === 'lock'
                      ? coralClass
                      : primaryClass} w-auto! shrink-0`
                  }
                  onClick={() => void periodAction(confirmation)}
                >
                  {confirmation === 'lock'
                    ? 'تأیید و قفل'
                    : 'تأیید بازکردن قفل'}
                </button>
              </div>
            </div>
          )}

          {data.has_reservations && (
            <p className="rounded-lg bg-raised p-3 text-xs leading-6 text-muted">
              این دوره دارای سابقه رزرو است؛ تغییر قیمت‌ها و بازکردن قفل مجاز نیست.
            </p>
          )}
        </>
      )}
    </section>
  )
}
