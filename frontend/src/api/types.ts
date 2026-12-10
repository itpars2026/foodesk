export type User = {
  id: number
  username: string
  first_name: string
  last_name: string
  is_active: boolean
  is_superuser: boolean
  must_change_password: boolean
  roles: string[]
  permissions: string[]
}

type ImageData = {
  url: string
  alt: string
}


type ReservationSideItem = {
  side: number
  side_name: string
  quantity: number
  unit_price: number
  total_price: number
}

type ReservationDrinkItem = {
  drink: number
  drink_name: string
  quantity: number
  unit_price: number
  total_price: number
}

export type CatalogItem = {
  id: number
  name: string
  price: number
  image: string | null
  image_data: ImageData
}

export type ReservationItem = {
  side_items: ReservationSideItem[]
  drink_items: ReservationDrinkItem[]
  id: number
  building: number | null
  building_number_snapshot: string | null
  side: number | null
  side_name: string | null
  drink: number | null
  drink_name: string | null
  food_price: number
  side_price: number
  drink_price: number
  food_quantity: number
  side_quantity: number
  drink_quantity: number
  is_current: boolean
  is_cancelled: boolean
  total_price: number
  datetime_created: string
  datetime_modified: string
}

export type Reservation = {
  id: number
  menu: number
  menu_date: string
  food_name: string
  status: 'res' | 'can'
  current_item: ReservationItem | null
  history: ReservationItem[]
  total_price: number
}

export type MenuCategory = {
  id: number
  name: string
  slug: string
  sort_order: number
  is_active: boolean
}

type MenuStatus = 'avl' | 'res' | 'can' | 'hol'

export type PricingPeriodStatus =
  | 'ready'
  | 'period_missing'
  | 'period_unlocked'

export type MenuPricingStatus =
  | PricingPeriodStatus
  | 'price_missing'

export type MonthlyCatalogPrice = {
  id: number
  price: number
}

export type MonthlyReservationPricing = {
  jalali_year: number
  jalali_month: number
  pricing_status: PricingPeriodStatus
  sides: MonthlyCatalogPrice[]
  drinks: MonthlyCatalogPrice[]
}

export type WeeklyMenu = {
  status?: MenuStatus
  category?: MenuCategory

  food_image: string | null
  food_image_data: ImageData
  id: number
  date: string
  food_name: string
  food_price: number | null
  pricing_status: MenuPricingStatus
  reservation: Reservation | null
  can_reserve: boolean
  is_holiday: boolean
  holiday_description: string | null
}




export type Profile = {
  personnel_number: string
  building: number | null
  building_number: string | null
  department: number | null
  department_number: string | null
}

export type ProfileOption = {
  id: number
  number: string
}

export type ProfileOptions = {
  buildings: ProfileOption[]
  departments: ProfileOption[]
}

export type NotificationItem = {
  id: number
  title: string
  message: string
  notification_type: 'info' | 'reminder' | 'warning'
  starts_at: string
  read_at: string | null
  is_read: boolean
}

export type NotificationListResponse = {
  count: number
  next: string | null
  previous: string | null
  results: NotificationItem[]
}

export type NotificationUnreadCount = {
  unread_count: number
}

export type NotificationReadAllResponse = {
  marked_read: number
  unread_count: number
}

export type SubsidyPreferenceMonth = {
  jalali_year: number
  jalali_month: number
  receive_subsidy: boolean
  can_change: boolean
  deadline: string
}
