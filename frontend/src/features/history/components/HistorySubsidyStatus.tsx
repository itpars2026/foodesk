import type { HistorySubsidyStatus } from '@/features/history/types'

type HistorySubsidyStatusProps = {
  month: { key: number }
  subsidyEnabled: boolean
  subsidyStatuses: Record<string, HistorySubsidyStatus>
}

export default function HistorySubsidyStatus({
  month,
  subsidyEnabled,
  subsidyStatuses,
}: HistorySubsidyStatusProps) {
const year = Math.floor(month.key / 100)
                      const monthNumber = month.key % 100
                      const monthId = `${year}-${String(monthNumber).padStart(2, '0')}`
                      const status = subsidyEnabled ? subsidyStatuses[monthId] : undefined

                      if (!status) return null

                      return (
                        <span
                          className={`mt-2 inline-flex rounded-lg border border-line px-2.5 py-1 text-xs font-semibold ${
                            status === 'دریافت یارانه'
                              ? 'text-positive'
                              : status === 'پرداخت آزاد'
                                ? 'text-accent'
                                : 'text-muted'
                          }`}
                        >
                          {status}
                        </span>
                      )
}
