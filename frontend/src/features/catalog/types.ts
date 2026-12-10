import type { CatalogItem } from '@/api/types'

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



export type MonthlyWorkbookResult = {
  sha256: string
  dry_run: boolean
  menus_created: number
  menus_unchanged: number
  foods: number
  sides: number
  drinks: number
}

export type MonthlyWorkbookPreview =
  MonthlyWorkbookResult & {
    dry_run: true
    preview_token: string
  }

export type MonthlyWorkbookImportInput = {
  file: File
  sha256: string
  preview_token: string
}



export type PricingPeriod = {
  id: number
  jalali_year: number
  jalali_month: number
  gregorian_start: string
  gregorian_end_exclusive: string
  is_locked: boolean
  locked_at: string | null
  locked_by: number | null
  has_reservations: boolean
  datetime_created: string
  datetime_modified: string
}

export type MonthlyFoodPriceInput = {
  food_id: number
  price: number
  container_price: number
}

export type MonthlyFoodPrice =
  MonthlyFoodPriceInput & {
    total_price: number
  }

export type MonthlySidePrice = {
  side_id: number
  price: number
}

export type MonthlyDrinkPrice = {
  drink_id: number
  price: number
}

export type PricingPeriodDetail = PricingPeriod & {
  foods: MonthlyFoodPrice[]
  sides: MonthlySidePrice[]
  drinks: MonthlyDrinkPrice[]
}

export type PricingPeriodCreateInput = {
  year: number
  month: number
}

export type PricingPeriodUpdateInput = {
  foods?: MonthlyFoodPriceInput[]
  sides?: MonthlySidePrice[]
  drinks?: MonthlyDrinkPrice[]
}

export type PricingOperationResult = {
  id: number
}

export type PricingPeriodActionInput =
  | {
      periodId: number
      action: 'lock' | 'copy-catalog' | 'copy-previous'
    }
  | {
      periodId: number
      action: 'unlock'
      reason: string
    }


export type MenuCategoryInput = {
  name: string
  sort_order: number
  is_active: boolean
}

export type MenuCategoryUpdateInput = {
  id: number
  body: Partial<MenuCategoryInput>
}
