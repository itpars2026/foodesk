import type {
  useReservationForm,
} from '@/features/reservations/hooks/useReservationForm'

type BuildingForm = Pick<
  ReturnType<typeof useReservationForm>,
  | 'current'
  | 'building'
  | 'setBuilding'
  | 'buildingOptions'
  | 'buildingLoading'
  | 'buildingLoadError'
>

type ReservationBuildingSelectionProps = {
  form: BuildingForm
  saving: boolean
  canceling: boolean
}

export default function ReservationBuildingSelection({
  form,
  saving,
  canceling,
}: ReservationBuildingSelectionProps) {
  const {
    current,
    building,
    setBuilding,
    buildingOptions,
    buildingLoading,
    buildingLoadError,
  } = form

  return (
    <>
<label className="m-0 grid min-w-0 grid-cols-2 items-center gap-3 text-sm font-semibold text-ink">
            <span className="min-w-0 text-center leading-6">ساختمان محل تحویل</span>
            <select
              className="min-h-[46px] min-w-0 w-full rounded-[9px] border border-line bg-surface px-[13px] py-[10px] text-ink"
              disabled={saving || canceling || buildingLoading || Boolean(buildingLoadError)}
              onChange={(event) => setBuilding(event.target.value)}
              required
              value={building}
            >
              <option value="">انتخاب ساختمان</option>
              {current?.building != null &&
                !buildingOptions.some((option) => option.id === current.building) && (
                  <option value={current.building}>
                    ساختمان {current.building_number_snapshot ?? 'قبلی'} (ثبت‌شده)
                  </option>
                )}
              {buildingOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  ساختمان {option.number}
                </option>
              ))}
            </select>
          </label>
          {buildingLoading && (
            <p className="m-0 text-xs text-muted" role="status">
              در حال دریافت اطلاعات ساختمان‌ها…
            </p>
          )}
          {buildingLoadError && (
            <p className="m-0 text-xs text-red-700" role="alert">
              دریافت ساختمان‌ها ناموفق بود: {buildingLoadError}
            </p>
          )}
    </>
  )
}
