import type { CatalogItem } from '../../api/types'

export type CatalogOptionKind = 'sides' | 'drinks'

export type CatalogKind =
  | 'foods'
  | CatalogOptionKind

export type FoodItem = CatalogItem & {
  container_price: number
  total_price: number
}

export type CatalogCreateInput =
  | {
      kind: 'foods'
      body: FormData
    }
  | {
      kind: 'sides' | 'drinks'
      body: FormData | string
    }

export type CatalogUpdateInput = {
  kind: CatalogKind
  id: number
  body: FormData | string
}

export type MenuCreateInput = {
  date: string
  food: number
  category: number
}

export type MenuCreateResponse = {
  id: number
  date: string
  food: number
  category: number
  food_name: string
  food_price: number
}
