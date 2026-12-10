import type {
  CatalogItem,
  WeeklyMenu,
} from '@/api/types'

import { isValidPrice } from './selection'

import type {
  CreateReservationPayload,
} from './mutations'

type Quantities = Record<number, number>

export type ReservationDraft = {
  foodQuantity: number
  sideQuantities: Quantities
  drinkQuantities: Quantities
}

export type ReservationDrafts = Record<number, ReservationDraft>

export function emptyReservationDraft(): ReservationDraft {
  return {
    foodQuantity: 1,
    sideQuantities: {},
    drinkQuantities: {},
  }
}

function validateQuantity(quantity: number): void {
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > 99
  ) {
    throw new Error('تعداد انتخاب‌شده معتبر نیست.')
  }
}

function selectedEntries(quantities: Quantities) {
  return Object.entries(quantities)
    .filter(([, quantity]) => quantity !== 0)
    .map(([id, quantity]) => {
      validateQuantity(quantity)

      const productId = Number(id)

      if (!Number.isSafeInteger(productId) || productId < 1) {
        throw new Error('شناسه قلم معتبر نیست.')
      }

      return {
        id: productId,
        quantity,
      }
    })
}

export function buildReservationItem(
  draft: ReservationDraft,
) {
  validateQuantity(draft.foodQuantity)

  return {
    food_quantity: draft.foodQuantity,

    sides: selectedEntries(draft.sideQuantities)
      .map(({ id, quantity }) => ({
        side: id,
        quantity,
      })),

    drinks: selectedEntries(draft.drinkQuantities)
      .map(({ id, quantity }) => ({
        drink: id,
        quantity,
      })),
  }
}

export function buildReservationBatch(
  menus: WeeklyMenu[],
  drafts: ReservationDrafts,
  building: number,
): CreateReservationPayload {
  if (!Number.isSafeInteger(building) || building < 1) {
    throw new Error('ساختمان انتخاب‌شده معتبر نیست.')
  }

  if (!menus.length) {
    throw new Error('حداقل یک غذا انتخاب کنید.')
  }

  const seen = new Set<number>()

  return {
    reservations: menus.map((menu) => {
      if (seen.has(menu.id)) {
        throw new Error('منوی تکراری انتخاب شده است.')
      }

      seen.add(menu.id)

      if (!drafts[menu.id]) {
        throw new Error('اطلاعات انتخاب غذا کامل نیست.')
      }

      return {
        menu: menu.id,
        building,
        ...buildReservationItem(drafts[menu.id]),
      }
    }),
  }
}

function checkedPrice(value: unknown): number {
  if (!isValidPrice(value)) {
    throw new Error('مبلغ قیمت‌گذاری معتبر نیست.')
  }

  return value
}

function checkedAdd(left: number, right: number): number {
  return checkedPrice(left + right)
}

function checkedMultiply(price: unknown, quantity: number): number {
  validateQuantity(quantity)

  return checkedPrice(
    checkedPrice(price) * quantity,
  )
}

function catalogTotal(
  items: CatalogItem[],
  quantities: Quantities,
): number {
  return selectedEntries(quantities)
    .reduce((sum, entry) => {
      const item = items.find(
        option => option.id === entry.id,
      )

      if (!item) {
        throw new Error('قلم انتخاب‌شده در دسترس نیست.')
      }

      return checkedAdd(
        sum,
        checkedMultiply(item.price, entry.quantity),
      )
    }, 0)
}

export function calculateOrderTotal(
  menus: WeeklyMenu[],
  drafts: ReservationDrafts,
  sides: CatalogItem[],
  drinks: CatalogItem[],
) {
  let foodSubtotal = 0
  let sideSubtotal = 0
  let drinkSubtotal = 0

  const seen = new Set<number>()

  for (const menu of menus) {
    if (seen.has(menu.id)) {
      throw new Error('منوی تکراری انتخاب شده است.')
    }

    seen.add(menu.id)

    const draft = drafts[menu.id]

    if (!draft) {
      throw new Error('اطلاعات انتخاب غذا کامل نیست.')
    }

    validateQuantity(draft.foodQuantity)

    if (menu.pricing_status !== 'ready') {
      throw new Error('قیمت غذا هنوز نهایی نشده است.')
    }

    foodSubtotal = checkedAdd(
      foodSubtotal,
      checkedMultiply(
        menu.food_price,
        draft.foodQuantity,
      ),
    )

    sideSubtotal = checkedAdd(
      sideSubtotal,
      catalogTotal(
        sides,
        draft.sideQuantities,
      ),
    )

    drinkSubtotal = checkedAdd(
      drinkSubtotal,
      catalogTotal(
        drinks,
        draft.drinkQuantities,
      ),
    )
  }

  return {
    foodSubtotal,
    sideSubtotal,
    drinkSubtotal,
    total: checkedAdd(
      checkedAdd(foodSubtotal, sideSubtotal),
      drinkSubtotal,
    ),
  }
}
