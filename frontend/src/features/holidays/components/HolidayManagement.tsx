import HolidayCreateForm from './HolidayCreateForm'
import HolidayList from './HolidayList'

import { useHolidayManagement } from '@/features/holidays/hooks/useHolidayManagement'

export default function HolidayManagement() {
  const management = useHolidayManagement()
  const { setPanelOpen } = management

  return (
    <details
      className="min-w-0 rounded-xl border border-line bg-surface"
      onToggle={(event) => {
        if (event.target === event.currentTarget) {
          setPanelOpen(event.currentTarget.open)
        }
      }}
    >
      <summary className="cursor-pointer bg-accent-soft px-5 py-5 text-base font-bold text-accent dark:bg-active">
        مدیریت تعطیلی‌های سازمانی
      </summary>

      <div className="grid gap-4 p-4">
        <HolidayCreateForm {...management} />

        <HolidayList {...management} />
      </div>
    </details>
  )
}
