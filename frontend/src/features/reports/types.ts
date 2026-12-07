export type BuildingReportDay = {
  date: string
  food: string
  reserved_count: number
  food_quantity: number
}

export type BuildingReport = {
  building_number: string
  reserved_count: number
  days: BuildingReportDay[]
}

export type BuildingReportResponse = {
  buildings: BuildingReport[]
}

export type ReportDateRange = {
  from: string
  to: string
}
