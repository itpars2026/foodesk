import { Save } from 'lucide-react'
import type { useProfileDetailsForm } from '@/features/profile/hooks/useProfileDetailsForm'
import ProfileSelect from './ProfileSelect'
import type { Profile, ProfileOptions } from '@/api/types'

export default function ProfileDetailsForm({ form, profile, options }: {
  form: ReturnType<typeof useProfileDetailsForm>
  profile: Profile
  options: ProfileOptions
}) {
  const {
    profileQuery,
    optionsQuery,
    building,
    department,
    buildingChanged,
    departmentChanged,
    setBuildingDraft,
    setDepartmentDraft,
    saving,
    saveError,
    saveSuccess,
    setSaveError,
    setSaveSuccess,
    savePreferences,
  } = form

  return (
    <form onSubmit={(event) => void savePreferences(event)} className="rounded-lg border border-line bg-surface p-4 sm:p-5">
    <div className="mb-5 flex flex-col gap-2 lg:mb-3">
      <label htmlFor="personnel-number" className="text-sm font-semibold text-ink">
        کد پرسنلی
      </label>
      <input
        id="personnel-number"
        value={profile.personnel_number}
        readOnly
        className="min-h-12 lg:min-h-10 rounded-lg border border-line bg-raised px-3 text-sm text-muted"
      />
    </div>

    <div className="grid grid-cols-2 gap-4 max-[680px]:grid-cols-1 lg:gap-3">
      <ProfileSelect
        id="profile-building"
        label="شماره ساختمان"
        value={building}
        currentNumber={profile.building_number}
        options={options.buildings}
        disabled={saving}
        onChange={(value) => {
          setBuildingDraft(
            value === String(profile?.building ?? '')
              ? null
              : value,
          )
          setSaveError('')
          setSaveSuccess('')
        }}
      />
      <ProfileSelect
        id="profile-department"
        label="شماره دپارتمان"
        value={department}
        currentNumber={profile.department_number}
        options={options.departments}
        disabled={saving}
        onChange={(value) => {
          setDepartmentDraft(
            value === String(profile?.department ?? '')
              ? null
              : value,
          )
          setSaveError('')
          setSaveSuccess('')
        }}
      />
    </div>

    {saveError && (
      <p role="alert" className="mt-4 text-sm text-negative">{saveError}</p>
    )}
    {saveSuccess && (
      <p role="status" className="mt-4 text-sm text-positive">{saveSuccess}</p>
    )}

    <div className="mt-6 flex justify-end lg:mt-3">
      <button
        type="submit"
        disabled={
          saving ||
          profileQuery.isFetching ||
          optionsQuery.isFetching ||
          (!buildingChanged && !departmentChanged)
        }
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-accent px-5 text-sm font-semibold text-[var(--accent-contrast)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Save aria-hidden="true" size={17} />
        {saving ? 'در حال ذخیره…' : 'ذخیره تغییرات'}
      </button>
    </div>
    </form>
  )
}
