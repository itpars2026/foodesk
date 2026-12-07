export type HistorySubsidyStatus =
  | 'دریافت یارانه'
  | 'پرداخت آزاد'
  | 'بدون سفارش'

export type HistorySubsidiesResponse = {
  months: {
    jalali_month: string
    status: HistorySubsidyStatus
  }[]
}
