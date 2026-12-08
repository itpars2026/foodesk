import { deferred } from '@tests/support/deferred'
import { act, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

import { useHolidayManagement } from '@/features/holidays/hooks/useHolidayManagement'

const base = '*/api/v1/menus/holidays'

const holiday = {
  id: 71,
  date: '2025-11-25',
  description: 'تعطیلی آزمایشی',
  is_active: true,
  created_by: null,
  cancelled_by: null,
  cancelled_at: null,
}


function setupManagement() {
  let management!: ReturnType<typeof useHolidayManagement>

  function Probe() {
    management = useHolidayManagement()
    return null
  }

  const view = renderWithQueryClient(<Probe />)

  return {
    ...view,
    get management() {
      return management
    },
  }
}

function setupHandlers() {
  const pending = deferred()
  const started = deferred()

  const counts = {
    create: 0,
    cancel: 0,
  }

  server.use(
    http.get(base, () =>
      HttpResponse.json({
        count: 1,
        next: null,
        previous: null,
        results: [holiday],
      }),
    ),

    http.get(`${base}/preview`, ({ request }) =>
      HttpResponse.json({
        date: new URL(request.url).searchParams.get('date'),
        is_holiday: false,
        reservation_count: 2,
        affected_users: 2,
        total_toman: 200000,
      }),
    ),

    http.get(`${base}/71/cancel-preview`, () =>
      HttpResponse.json({
        id: 71,
        date: holiday.date,
        reservation_count: 2,
        affected_users: 2,
        total_toman: 200000,
      }),
    ),

    http.post(base, async () => {
      counts.create += 1
      started.release()

      await pending.promise

      return HttpResponse.json(
        { id: 91 },
        { status: 201 },
      )
    }),

    http.post(`${base}/71/cancel`, async () => {
      counts.cancel += 1
      started.release()

      await pending.promise

      return HttpResponse.json({
        restored_count: 2,
      })
    }),
  )

  return { counts, pending, started }
}

async function prepareCreation(
  view: ReturnType<typeof setupManagement>,
) {
  act(() => {
    view.management.setPanelOpen(true)
    view.management.updateDescription('تعطیلی جدید')
  })

  await waitFor(() => {
    expect(view.management.loading).toBe(false)
  })

  await act(async () => {
    await view.management.handlePreview()
  })

  expect(view.management.preview).not.toBeNull()
}

async function prepareCancellation(
  view: ReturnType<typeof setupManagement>,
) {
  act(() => {
    view.management.setPanelOpen(true)
  })

  await waitFor(() => {
    expect(view.management.holidays).toHaveLength(1)
    expect(view.management.loading).toBe(false)
  })

  await act(async () => {
    await view.management.handleCancelPreview(holiday)
  })

  expect(view.management.cancelPreview?.id).toBe(71)
}

describe('Holiday management operation safety', () => {
  it('blocks duplicate creation before React rerenders', async () => {
    const { counts, pending, started } = setupHandlers()
    const view = setupManagement()

    await prepareCreation(view)

    try {
      await act(async () => {
        const first = view.management.handleConfirm()
        const duplicate = view.management.handleConfirm()

        await duplicate
        await started.promise

        expect(counts.create).toBe(1)

        pending.release()

        await first
      })

      expect(counts.create).toBe(1)
      expect(view.management.notice).toContain('تعطیلی ثبت شد')
      expect(view.management.busy).toBe(false)

      console.info('HOLIDAY_DUPLICATE_CREATE_BLOCKED=SUCCESS')
    } finally {
      pending.release()
    }
  })

  it('blocks duplicate cancellation before React rerenders', async () => {
    const { counts, pending, started } = setupHandlers()
    const view = setupManagement()

    await prepareCancellation(view)

    try {
      await act(async () => {
        const first =
          view.management.handleConfirmCancellation()

        const duplicate =
          view.management.handleConfirmCancellation()

        await duplicate
        await started.promise

        expect(counts.cancel).toBe(1)

        pending.release()

        await first
      })

      expect(counts.cancel).toBe(1)

      expect(view.management.notice).toBe(
        'تعطیلی لغو شد و ۲ رزرو بازیابی شد.',
      )

      expect(view.management.busy).toBe(false)

      console.info('HOLIDAY_DUPLICATE_CANCEL_BLOCKED=SUCCESS')
    } finally {
      pending.release()
    }
  })

  it('blocks cancellation confirmation during creation', async () => {
    const { counts, pending, started } = setupHandlers()
    const view = setupManagement()

    await prepareCancellation(view)

    // Preserve a previously available cancellation callback.
    const confirmCancellation =
      view.management.handleConfirmCancellation

    await prepareCreation(view)

    try {
      await act(async () => {
        const creation =
          view.management.handleConfirm()

        await started.promise

        await confirmCancellation()

        expect(counts.create).toBe(1)
        expect(counts.cancel).toBe(0)

        pending.release()

        await creation
      })

      expect(counts.create).toBe(1)
      expect(counts.cancel).toBe(0)

      console.info('HOLIDAY_CROSS_OPERATION_LOCK=SUCCESS')
    } finally {
      pending.release()
    }
  })

  it('does not publish creation success after session closure', async () => {
    const { counts, pending, started } = setupHandlers()
    const view = setupManagement()

    await prepareCreation(view)

    try {
      await act(async () => {
        const creation =
          view.management.handleConfirm()

        await started.promise

        expect(counts.create).toBe(1)

        view.mutationScope.close()

        pending.release()

        await creation
      })

      expect(view.management.notice).toBe('')

      expect(view.management.description).toBe(
        'تعطیلی جدید',
      )

      console.info('HOLIDAY_CLOSED_SESSION_UI_SAFE=SUCCESS')
    } finally {
      pending.release()
    }
  })
})
