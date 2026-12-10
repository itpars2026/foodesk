import { useRef, useState } from 'react'
import type { FormEvent } from 'react'

import type {
  CatalogItem,
  WeeklyMenu,
} from '@/api/types'

import { useSessionLifecycle } from '@/hooks/useSessionLifecycle'
import { getApiMessage } from '@/utils/errors'

import {
  buildReservationBatch,
  buildReservationItem,
} from '@/features/reservations/orderDraft'

import {
  selectedCatalogPricesMatch,
  selectedMenuPricesMatch,
} from '@/features/reservations/priceValidation'

import {
  fetchReservationPrices,
} from '@/features/reservations/pricePreflight'

import { useReservationMutations } from '@/features/reservations/mutations'

import type {
  useReservationForm,
} from './useReservationForm'

type SubmissionForm = Pick<
  ReturnType<typeof useReservationForm>,
  | 'current'
  | 'building'
  | 'buildingOptions'
  | 'buildingLoading'
  | 'buildingLoadError'
  | 'drafts'
  | 'activeMenus'
  | 'selectedMenus'
  | 'hasNewSelections'
>

type ReservationSubmissionOptions = {
  menu: WeeklyMenu
  sides: CatalogItem[]
  drinks: CatalogItem[]
  weekStart: string
  onPriceChanged: () => Promise<void>
  onClose: () => void
  pricingError: string
  form: SubmissionForm
}

export function useReservationSubmission({
  menu,
  sides,
  drinks,
  weekStart,
  onPriceChanged,
  onClose,
  pricingError,
  form,
}: ReservationSubmissionOptions) {
  const {
    current,
    building,
    buildingOptions,
    buildingLoading,
    buildingLoadError,
    drafts,
    activeMenus,
    selectedMenus,
    hasNewSelections,
  } = form

  const mutations = useReservationMutations()
  const { scope: mutationScope, canUpdateUI } = useSessionLifecycle()
  const operationLock = useRef(false)

  const [checkingPrices, setCheckingPrices] = useState(false)
  const [priceChanged, setPriceChanged] = useState(false)


  function requestClose() {
    if (!operationLock.current) {
      onClose()
    }
  }

  const saving =
    checkingPrices ||
    mutations.create.isPending ||
    mutations.update.isPending

  const canceling = mutations.cancel.isPending
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [cancelled, setCancelled] = useState(false)
  async function save(event: FormEvent) {
    event.preventDefault()

    if (
      operationLock.current ||
      saving ||
      canceling ||
      !mutationScope.isActive()
    ) {
      return
    }

    setError('')

    if (priceChanged) {
      setError('اطلاعات تغییر کرده است. پنجره رزرو را ببندید و دوباره باز کنید.')
      return
    }

    if (!hasNewSelections && !menu.reservation) {
      setError('حداقل یک غذا انتخاب کنید.')
      return
    }

    if (!building || !Number.isInteger(Number(building))) {
      setError('انتخاب ساختمان محل تحویل الزامی است.')
      return
    }

    if (buildingLoading || buildingLoadError) {
      setError('اطلاعات ساختمان‌ها هنوز آماده نیست.')
      return
    }

    if (pricingError) {
      setError(pricingError)
      return
    }

    if (
      hasNewSelections &&
      !buildingOptions.some(
        option => option.id === Number(building),
      )
    ) {
      setError('ساختمان انتخاب‌شده برای رزرو جدید معتبر نیست.')
      return
    }

    operationLock.current = true

    try {
      const batch = hasNewSelections
        ? buildReservationBatch(
            selectedMenus,
            drafts,
            Number(building),
          )
        : null

      const item = !hasNewSelections && menu.reservation
        ? {
            ...(
              building !== (current?.building?.toString() ?? '')
                ? { building: Number(building) }
                : {}
            ),
            ...buildReservationItem(drafts[menu.id]),
          }
        : null

      setCheckingPrices(true)

      const latest = await mutationScope.run((signal) =>
        fetchReservationPrices(weekStart, menu.date, signal),
      )

      if (!canUpdateUI()) {
        return
      }

      const pricesMatch =
        selectedMenuPricesMatch(activeMenus, latest.menus) &&
        activeMenus.every(option => {
          const draft = drafts[option.id]

          return (
            draft !== undefined &&
            option.date === menu.date &&
            selectedCatalogPricesMatch(
              sides,
              latest.sides,
              draft.sideQuantities,
            ) &&
            selectedCatalogPricesMatch(
              drinks,
              latest.drinks,
              draft.drinkQuantities,
            )
          )
        })

      if (!pricesMatch) {
        setPriceChanged(true)
        setError(
          'قیمت یا وضعیت اقلام تغییر کرده است. پنجره رزرو را ببندید و دوباره باز کنید.',
        )

        await onPriceChanged()
        return
      }

      setCheckingPrices(false)

      if (batch) {
        await mutations.create.mutateAsync(batch)
      } else if (menu.reservation && item) {
        await mutations.update.mutateAsync({
          id: menu.reservation.id,
          item,
        })
      }

      if (canUpdateUI()) {
        setSaved(true)
      }
    } catch (saveError) {
      if (canUpdateUI()) {
        setError(getApiMessage(saveError))
      }
    } finally {
      if (canUpdateUI()) {
        setCheckingPrices(false)
      }

      operationLock.current = false
    }
  }

  async function cancelReservation() {
    if (
      !menu.reservation ||
      operationLock.current ||
      saving ||
      canceling ||
      !mutationScope.isActive()
    ) {
      return
    }

    operationLock.current = true
    setError('')

    try {
      await mutations.cancel.mutateAsync(
        menu.reservation.id,
      )

      if (canUpdateUI()) {
        setCancelled(true)
      }
    } catch (cancelError) {
      if (canUpdateUI()) {
        setError(getApiMessage(cancelError))
      }
    } finally {
      operationLock.current = false
    }
  }

  return {
    operationLock,
    checkingPrices,
    priceChanged,
    saving,
    canceling,
    error,
    saved,
    cancelled,
    requestClose,
    save,
    cancelReservation,
  }
}
