import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import type {
  WeeklyMenu,
} from '@/api/types'

import type {
  CatalogQuantities,
} from '@/components/ui/CatalogMultiSelect'

import { profileQueries } from '@/features/profile/queries'
import { getApiMessage } from '@/utils/errors'
import { initialQuantities } from '@/features/reservations/selection'
import {
  emptyReservationDraft,
} from '@/features/reservations/orderDraft'
import type {
  ReservationDraft,
  ReservationDrafts,
} from '@/features/reservations/orderDraft'

export function useReservationForm(
  menu: WeeklyMenu,
  dayMenus: WeeklyMenu[],
) {
  const current = menu.reservation?.current_item
  const [buildingOverride, setBuilding] =
    useState<string | null>(null)

  const profileQuery = useQuery(profileQueries.details())
  const optionsQuery = useQuery(profileQueries.options())

  const buildingOptions = optionsQuery.data?.buildings ?? []

  const buildingLoading =
    profileQuery.isPending ||
    profileQuery.isFetching ||
    optionsQuery.isPending ||
    optionsQuery.isFetching

  const buildingQueryError =
    profileQuery.error ?? optionsQuery.error

  const buildingLoadError = buildingQueryError
    ? getApiMessage(buildingQueryError)
    : ''

  const profileBuilding = profileQuery.data?.building

  const defaultBuilding = menu.reservation
    ? (current?.building?.toString() ?? '')
    : profileBuilding != null &&
        buildingOptions.some(
          (option) => option.id === profileBuilding,
        )
      ? String(profileBuilding)
      : ''

  const building = buildingOverride ?? defaultBuilding
  const [drafts, setDrafts] = useState<ReservationDrafts>(() => {
    const initial: ReservationDrafts = Object.fromEntries(
      dayMenus.map(option => [
        option.id,
        emptyReservationDraft(),
      ]),
    )

    initial[menu.id] = {
      foodQuantity: current?.food_quantity ?? 1,

      sideQuantities: initialQuantities(
        current?.side_items?.map(entry => ({
          id: entry.side,
          quantity: entry.quantity,
        })),
        current?.side,
        current?.side_quantity,
      ),

      drinkQuantities: initialQuantities(
        current?.drink_items?.map(entry => ({
          id: entry.drink,
          quantity: entry.quantity,
        })),
        current?.drink,
        current?.drink_quantity,
      ),
    }

    return initial
  })

  function updateDraft(
    menuId: number,
    update: (draft: ReservationDraft) => ReservationDraft,
  ) {
    setDrafts(previous => ({
      ...previous,
      [menuId]: update(
        previous[menuId] ?? emptyReservationDraft(),
      ),
    }))
  }

  const [selectedMenuIds, setSelectedMenuIds] = useState<number[]>(
    () => menu.reservation ? [] : [menu.id],
  )

  const selectedMenus = dayMenus.filter(
    (option) =>
      selectedMenuIds.includes(option.id) &&
      option.can_reserve &&
      !option.reservation,
  )

  const hasNewSelections = selectedMenus.length > 0

  const activeMenus = hasNewSelections
    ? selectedMenus
    : menu.reservation ? [menu] : []

  const [preferredMenuId, setActiveMenuId] =
    useState(menu.id)

  const activeMenu =
    activeMenus.find(option => option.id === preferredMenuId)
    ?? activeMenus[0]

  const activeMenuId = activeMenu?.id

  const activeDraft = activeMenuId !== undefined
    ? drafts[activeMenuId] ?? emptyReservationDraft()
    : emptyReservationDraft()

  function setFoodQuantity(quantity: number) {
    if (activeMenuId === undefined) return

    updateDraft(activeMenuId, draft => ({
      ...draft,
      foodQuantity: quantity,
    }))
  }

  function setSideQuantities(quantities: CatalogQuantities) {
    if (activeMenuId === undefined) return

    updateDraft(activeMenuId, draft => ({
      ...draft,
      sideQuantities: quantities,
    }))
  }

  function setDrinkQuantities(quantities: CatalogQuantities) {
    if (activeMenuId === undefined) return

    updateDraft(activeMenuId, draft => ({
      ...draft,
      drinkQuantities: quantities,
    }))
  }

  return {
    current,
    building,
    setBuilding,
    buildingOptions,
    buildingLoading,
    buildingLoadError,
    drafts,
    activeMenus,
    activeMenu,
    setActiveMenuId,
    sideQuantities: activeDraft.sideQuantities,
    setSideQuantities,
    drinkQuantities: activeDraft.drinkQuantities,
    setDrinkQuantities,
    foodQuantity: activeDraft.foodQuantity,
    setFoodQuantity,
    selectedMenuIds,
    setSelectedMenuIds,
    selectedMenus,
    hasNewSelections,
  }
}
