export type Holiday = {
  id: number
  date: string
  description: string
  is_active: boolean
  cancelled_by: {
    id: number
    username: string
    full_name: string
  } | null
  cancelled_at: string | null
  created_by: {
    id: number
    username: string
    full_name: string
  } | null
}

export type HolidayFilter = 'all' | 'active' | 'cancelled'

export type HolidayPage = {
  count: number
  next: string | null
  previous: string | null
  results: Holiday[]
}

export type HolidayPreview = {
  date: string
  is_holiday: boolean
  reservation_count: number
  affected_users: number
  total_toman: number
}

export type HolidayCancelPreview = {
  id: number
  date: string
  reservation_count: number
  affected_users: number
  total_toman: number
}
