import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'

import { profileQueries } from '@/features/profile/queries'
import { useUpdateProfileMutation } from '@/features/profile/mutations'
import { getApiMessage } from '@/utils/errors'

import type {
  useProfileSubmissionGuard,
} from './useProfileSubmissionGuard'

type SubmissionGuard = ReturnType<typeof useProfileSubmissionGuard>

export function useProfileDetailsForm(
  guard: SubmissionGuard,
) {
  const { canUpdateUI, beginSubmission } = guard
  const profileMutation = useUpdateProfileMutation()
  const profileQuery = useQuery(profileQueries.details())
  const optionsQuery = useQuery(profileQueries.options())

  const profile = profileQuery.data ?? null
  const options = optionsQuery.data ?? null

  const [buildingDraft, setBuildingDraft] = useState<string | null>(null)
  const [departmentDraft, setDepartmentDraft] = useState<string | null>(null)

  const building = buildingDraft ?? String(profile?.building ?? '')
  const department = departmentDraft ?? String(profile?.department ?? '')

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')

  const buildingChanged =
    profile !== null &&
    building !== '' &&
    building !== String(profile.building ?? '')

  const departmentChanged =
    profile !== null &&
    department !== '' &&
    department !== String(profile.department ?? '')

  async function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (
      !profile ||
      !options ||
      saving ||
      profileQuery.isFetching ||
      optionsQuery.isFetching ||
      !profileQuery.isSuccess ||
      !optionsQuery.isSuccess
    ) return
    if (!buildingChanged && !departmentChanged) return

    const changes: { building?: number; department?: number } = {}

    if (buildingChanged) {
      changes.building = Number(building)
    }

    if (departmentChanged) {
      changes.department = Number(department)
    }

    const release = beginSubmission()
    if (!release) return

    setSaving(true)
    setSaveError('')
    setSaveSuccess('')

    try {
      await profileMutation.mutateAsync(changes)

      if (!canUpdateUI()) return

      setBuildingDraft(null)
      setDepartmentDraft(null)
      setSaveSuccess('اطلاعات پروفایل با موفقیت ذخیره شد.')
    } catch (error) {
      if (canUpdateUI()) {
        setSaveError(getApiMessage(error))
      }
    } finally {
      release()

      if (canUpdateUI()) {
        setSaving(false)
      }
    }
  }


  return {
    profile,
    options,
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
  }
}
