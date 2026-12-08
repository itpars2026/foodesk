import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { subsidyQueries } from '@/features/subsidy/queries'
import { useUpdateSubsidyMutation } from '@/features/subsidy/mutations'
import { useProfileSubmissionGuard } from '@/features/profile/hooks/useProfileSubmissionGuard'
import type { SubsidyPreferenceMonth } from '@/api/types'
import { getApiMessage } from '@/utils/errors'
import { monthKey } from '@/features/subsidy/formatting'

export function useSubsidyPreferences() {
  const preferencesQuery = useQuery(
    subsidyQueries.preferences(true),
  )

  const mutation = useUpdateSubsidyMutation()

  const {
    canUpdateUI,
    beginSubmission,
  } = useProfileSubmissionGuard()

  const months = preferencesQuery.data?.months ?? []

  const [choices, setChoices] = useState<Record<string, boolean>>({})

  const loading = preferencesQuery.isFetching

  const loadError = preferencesQuery.error
    ? getApiMessage(preferencesQuery.error)
    : ''
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [pendingMonth, setPendingMonth] = useState<SubsidyPreferenceMonth | null>(null)
  const [error, setError] = useState('')
  const [successKey, setSuccessKey] = useState<string | null>(null)

  async function saveMonth(month: SubsidyPreferenceMonth) {
    const key = monthKey(month)

    if (
      savingKey !== null ||
      preferencesQuery.isFetching ||
      !preferencesQuery.isSuccess
    ) return

    const currentMonth = months.find(
      item => monthKey(item) === key,
    )

    const selected = choices[key]

    if (!currentMonth || !currentMonth.can_change) {
      setError(
        'امکان تغییر وضعیت این ماه وجود ندارد. لطفاً تنظیمات را مجدداً بررسی کنید.',
      )
      return
    }

    if (
      selected === undefined ||
      selected === currentMonth.receive_subsidy
    ) {
      setPendingMonth(null)
      return
    }

    if (
      currentMonth.receive_subsidy !== month.receive_subsidy
    ) {
      setPendingMonth(currentMonth)
      setError('وضعیت فعلی این ماه تغییر کرده است. لطفاً مجدداً تأیید کنید.')
      return
    }

    const release = beginSubmission()

    if (!release) return

    setSavingKey(key)
    setError('')
    setSuccessKey(null)

    try {
      await mutation.mutateAsync({
        jalali_year: currentMonth.jalali_year,
        jalali_month: currentMonth.jalali_month,
        receive_subsidy: selected,
      })

      if (!canUpdateUI()) return

      setChoices(current => {
        const next = { ...current }
        delete next[key]
        return next
      })

      setSuccessKey(key)
      setPendingMonth(null)
    } catch (reason) {
      if (canUpdateUI()) {
        setError(getApiMessage(reason))
      }
    } finally {
      release()

      if (canUpdateUI()) {
        setSavingKey(null)
      }
    }
  }

  return {
    preferencesQuery,
    months,
    choices,
    setChoices,
    loading,
    loadError,
    savingKey,
    pendingMonth,
    setPendingMonth,
    error,
    setError,
    successKey,
    setSuccessKey,
    saveMonth,
  }
}
