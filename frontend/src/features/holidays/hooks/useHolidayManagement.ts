import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/app/queryKeys'
import { ApiError } from '@/api/client'
import { useSessionLifecycle } from '@/hooks/useSessionLifecycle'
import { getApiMessage } from '@/utils/errors'

import { holidayQueries } from '@/features/holidays/queries'
import { useHolidayMutations } from '@/features/holidays/mutations'

import type {
  Holiday,
  HolidayFilter,
  HolidayPreview,
  HolidayCancelPreview,
} from '@/features/holidays/types'

import {
  formatNumber,
  getTehranToday,
} from '@/features/holidays/formatting'

const PAGE_SIZE = 5

export function useHolidayManagement() {
  const [date, setDate] = useState(getTehranToday)
  const [description, setDescription] = useState('')
  const queryClient = useQueryClient()
  const mutations = useHolidayMutations()
  const { scope: mutationScope, canUpdateUI } = useSessionLifecycle()
  const [panelOpen, setPanelOpen] = useState(false)
  const [filter, setFilter] = useState<HolidayFilter>('all')
  const [page, setPage] = useState(1)
  const listOptions = holidayQueries.list(filter, page)

  const listQuery = useQuery({
    ...listOptions,
    enabled: panelOpen,
  })

  const listRequestError = listQuery.error

  const invalidPage =
    page > 1 &&
    listRequestError instanceof ApiError &&
    listRequestError.status === 404 &&
    listRequestError.details !== null &&
    typeof listRequestError.details === 'object' &&
    'code' in listRequestError.details &&
    listRequestError.details.code === 'invalid_page'

  const loading =
    listQuery.isPending ||
    listQuery.isFetching ||
    invalidPage

  const listError =
    !loading && listRequestError
      ? getApiMessage(listRequestError)
      : ''

  const holidays = listQuery.data?.results ?? []
  const total = listQuery.data?.count ?? 0

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const [preview, setPreview] = useState<HolidayPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const requestId = useRef(0)
  const submittingRef = useRef(false)
  const [cancelPreview, setCancelPreview] = useState<HolidayCancelPreview | null>(null)

  if (invalidPage && !listQuery.isFetching) {
    setCancelPreview(null)
    setPage(1)
  }

  function checkMutationRefresh() {
    const state = queryClient.getQueryState(
      listOptions.queryKey,
    )

    const err = state?.error

    const recoverablePage =
      page > 1 &&
      err instanceof ApiError &&
      err.status === 404 &&
      err.details !== null &&
      typeof err.details === 'object' &&
      'code' in err.details &&
      err.details.code === 'invalid_page'

    if (err && !recoverablePage) {
      setError(
        'عملیات با موفقیت انجام شد، اما تازه‌سازی فهرست تعطیلی‌ها ناموفق بود. لطفاً فهرست را تازه‌سازی کنید.',
      )
    }
  }

  async function loadHolidays() {
    try {
      await queryClient.cancelQueries({
        queryKey: listOptions.queryKey,
        exact: true,
      })

      await queryClient.fetchQuery(listOptions)

      return true
    } catch {
      return false
    }
  }

  function updateFilter(value: HolidayFilter) {
    if (busy || value === filter) return

    setCancelPreview(null)
    setFilter(value)
    setPage(1)
  }

  function updatePage(value: number) {
    if (busy || loading || value < 1 || value > totalPages || value === page) return

    setCancelPreview(null)
    setPage(value)
  }

  function cancelPendingPreviews() {
    void queryClient.cancelQueries({
      queryKey: queryKeys.holidays.previews,
    })

    void queryClient.cancelQueries({
      queryKey: queryKeys.holidays.cancelPreviews,
    })
  }

  useEffect(() => {
    return () => {
      requestId.current += 1

      void queryClient.cancelQueries({
        queryKey: queryKeys.holidays.previews,
      })

      void queryClient.cancelQueries({
        queryKey: queryKeys.holidays.cancelPreviews,
      })
    }
  }, [queryClient])

  async function handlePreview() {
    if (!description.trim() || busy || submittingRef.current) return

    const currentRequest = ++requestId.current
    const requestedDate = date

    setBusy(true)
    setPreview(null)
    setError('')
    setNotice('')

    try {
      const result = await queryClient.fetchQuery(
        holidayQueries.preview(requestedDate),
      )
      if (currentRequest === requestId.current) {
        setPreview(result)
      }
    } catch (err) {
      if (currentRequest === requestId.current) {
        setError(getApiMessage(err))
      }
    } finally {
      if (currentRequest === requestId.current) {
        setBusy(false)
      }
    }
  }

  async function handleConfirm() {
    if (!mutationScope.isActive() || !preview || preview.is_holiday || preview.date !== date || busy || !description.trim() || submittingRef.current) return

    submittingRef.current = true
    requestId.current += 1
    setBusy(true)
    setError('')
    setNotice('')

    try {
      await mutations.create.mutateAsync({
        date,
        description: description.trim(),
      })

      if (!canUpdateUI()) return

      setPreview(null)
      setDescription('')
      setNotice('تعطیلی ثبت شد. رزروهای فعال این تاریخ لغو شدند.')
      checkMutationRefresh()
    } catch (err) {
      if (canUpdateUI()) {
        setPreview(null)
        setError(getApiMessage(err))
      }
    } finally {
      submittingRef.current = false

      if (canUpdateUI()) {
        setBusy(false)
      }
    }
  }

  function updateDescription(value: string) {
    if (submittingRef.current) return
    requestId.current += 1
    cancelPendingPreviews()
    setDescription(value)
    setPreview(null)
    setBusy(false)
  }

  function updateDate(value: string) {
    if (submittingRef.current) return
    requestId.current += 1
    cancelPendingPreviews()
    setDate(value)
    setPreview(null)
    setBusy(false)
    setError('')
    setNotice('')
  }

  const exists =
    !loading &&
    !listError &&
    holidays.some((holiday) => holiday.date === date && holiday.is_active)

  async function handleCancelPreview(holiday: Holiday) {
    if (busy || submittingRef.current || !holiday.is_active ||
        holiday.date >= getTehranToday()) return

    const currentRequest = ++requestId.current
    setBusy(true)
    setCancelPreview(null)
    setPreview(null)
    setError('')
    setNotice('')

    try {
      const result = await queryClient.fetchQuery(
        holidayQueries.cancelPreview(holiday.id),
      )
      if (currentRequest === requestId.current) {
        setCancelPreview(result)
      }
    } catch (err) {
      if (currentRequest === requestId.current) setError(getApiMessage(err))
    } finally {
      if (currentRequest === requestId.current) setBusy(false)
    }
  }

  async function handleConfirmCancellation() {
    if (!mutationScope.isActive() || !cancelPreview || busy || submittingRef.current) return

    const holiday = holidays.find((item) => item.id === cancelPreview.id)
    if (loading || listError || !holiday?.is_active || holiday.date >= getTehranToday()) {
      setCancelPreview(null)
      return
    }

    submittingRef.current = true
    ++requestId.current
    setBusy(true)
    setError('')
    setNotice('')

    try {
      const result = await mutations.cancel.mutateAsync(
        holiday.id,
      )

      if (!canUpdateUI()) return
      setCancelPreview(null)
      setNotice(
        `تعطیلی لغو شد و ${formatNumber(result.restored_count)} رزرو بازیابی شد.`,
      )
      checkMutationRefresh()
    } catch (err) {
      if (canUpdateUI()) {
        setCancelPreview(null)
        setError(getApiMessage(err))
      }
    } finally {
      submittingRef.current = false

      if (canUpdateUI()) {
        setBusy(false)
      }
    }
  }

  return {
    date,
    description,
    setPanelOpen,
    filter,
    page,
    loading,
    listError,
    holidays,
    total,
    totalPages,
    preview,
    setPreview,
    busy,
    error,
    notice,
    cancelPreview,
    setCancelPreview,
    exists,
    loadHolidays,
    updateFilter,
    updatePage,
    updateDate,
    updateDescription,
    handlePreview,
    handleConfirm,
    handleCancelPreview,
    handleConfirmCancellation,
  }
}
