import { deferred } from '@tests/support/deferred'
import type { FormEvent } from 'react'
import { act, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'
import type { NotificationItem } from '@/api/types'

import { useNotificationBell } from '@/features/notifications/hooks/useNotificationBell'
import { useNotificationManagement } from '@/features/notifications/hooks/useNotificationManagement'

const base = '*/api/v1/notifications'

const notification: NotificationItem = {
  id: 42,
  title: 'اعلان آزمایشی',
  message: 'متن اعلان',
  notification_type: 'info',
  starts_at: '2026-12-06T08:00:00Z',
  read_at: null,
  is_read: false,
}


function submitEvent() {
  return {
    preventDefault: vi.fn(),
  } as unknown as FormEvent<HTMLFormElement>
}

function setupPublication() {
  let management!: ReturnType<
    typeof useNotificationManagement
  >

  const payloads: unknown[] = []
  const pending = deferred()

  server.use(
    http.post(`${base}/manage`, async ({ request }) => {
      payloads.push(await request.json())

      await pending.promise

      return HttpResponse.json({
        id: 51,
        title: 'اطلاعیه آزمایشی',
        recipient_count: 25,
        send_to_all: true,
        role_names: [],
      }, { status: 201 })
    }),
  )

  function Probe() {
    management = useNotificationManagement(false)
    return null
  }

  const view = renderWithQueryClient(<Probe />)

  act(() => {
    management.setTitle('اطلاعیه آزمایشی')
    management.setMessage('متن اطلاعیه')
  })

  return {
    ...view,
    payloads,
    release: pending.release,

    get management() {
      return management
    },
  }
}

function setupInbox(twoBells = false) {
  let first!: ReturnType<typeof useNotificationBell>
  let second!: ReturnType<typeof useNotificationBell>

  let readRequests = 0
  let readAllRequests = 0
  let isRead = false

  const pending = deferred()

  server.use(
    http.get(`${base}/unread-count`, () =>
      HttpResponse.json({
        unread_count: isRead ? 0 : 1,
      }),
    ),

    http.get(base, () =>
      HttpResponse.json({
        count: 1,
        next: null,
        previous: null,
        results: [{
          ...notification,
          is_read: isRead,
          read_at: isRead
            ? '2026-12-06T09:00:00Z'
            : null,
        }],
      }),
    ),

    http.post(`${base}/42/read`, async () => {
      readRequests += 1

      await pending.promise

      isRead = true

      return HttpResponse.json({
        ...notification,
        is_read: true,
        read_at: '2026-12-06T09:00:00Z',
      })
    }),

    http.post(`${base}/read-all`, () => {
      readAllRequests += 1
      isRead = true

      return HttpResponse.json({
        marked_read: 1,
        unread_count: 0,
      })
    }),
  )

  function FirstProbe() {
    first = useNotificationBell()
    return null
  }

  function SecondProbe() {
    second = useNotificationBell()
    return null
  }

  const view = renderWithQueryClient(
    <>
      <FirstProbe />
      {twoBells && <SecondProbe />}
    </>,
  )

  return {
    ...view,
    release: pending.release,

    get first() {
      return first
    },

    get second() {
      return second
    },

    get readRequests() {
      return readRequests
    },

    get readAllRequests() {
      return readAllRequests
    },
  }
}

async function openInbox(
  view: ReturnType<typeof setupInbox>,
  twoBells = false,
) {
  await waitFor(() => {
    expect(view.first.unreadCount).toBe(1)

    if (twoBells) {
      expect(view.second.unreadCount).toBe(1)
    }
  })

  act(() => {
    view.first.togglePanel()

    if (twoBells) {
      view.second.togglePanel()
    }
  })

  await waitFor(() => {
    expect(view.first.loading).toBe(false)
    expect(view.first.items).toHaveLength(1)

    if (twoBells) {
      expect(view.second.loading).toBe(false)
      expect(view.second.items).toHaveLength(1)
    }
  })
}

describe('Notification publication operation safety', () => {
  it('blocks duplicate publication before React rerenders', async () => {
    const view = setupPublication()

    try {
      const submit = view.management.createNotification

      let operations!: Promise<void>[]

      act(() => {
        operations = [
          submit(submitEvent()),
          submit(submitEvent()),
        ]
      })

      await waitFor(() => {
        expect(view.payloads).toHaveLength(1)
      })

      await act(async () => {
        view.release()
        await Promise.all(operations)
      })

      expect(view.payloads).toEqual([{
        title: 'اطلاعیه آزمایشی',
        message: 'متن اطلاعیه',
        notification_type: 'info',
        send_to_all: true,
      }])

      expect(view.management.success).not.toBe('')
      expect(view.management.title).toBe('')
      expect(view.management.message).toBe('')
      expect(view.management.submitting).toBe(false)

      console.info(
        'NOTIFICATION_DUPLICATE_PUBLICATION_BLOCKED=SUCCESS',
      )
    } finally {
      view.release()
    }
  })

  it('blocks publication in a closed session', async () => {
    const view = setupPublication()

    try {
      view.mutationScope.close()

      await act(async () => {
        await view.management.createNotification(
          submitEvent(),
        )
      })

      expect(view.payloads).toHaveLength(0)
      expect(view.management.success).toBe('')
      expect(view.management.title).toBe(
        'اطلاعیه آزمایشی',
      )

      console.info(
        'NOTIFICATION_CLOSED_PUBLICATION_BLOCKED=SUCCESS',
      )
    } finally {
      view.release()
    }
  })

  it('does not publish late success after session closure', async () => {
    const view = setupPublication()

    try {
      let operation!: Promise<void>

      act(() => {
        operation =
          view.management.createNotification(submitEvent())
      })

      await waitFor(() => {
        expect(view.payloads).toHaveLength(1)
      })

      await act(async () => {
        view.mutationScope.close()
        view.release()

        await operation
      })

      expect(view.management.success).toBe('')
      expect(view.management.error).toBe('')
      expect(view.management.title).toBe(
        'اطلاعیه آزمایشی',
      )

      expect(view.management.message).toBe(
        'متن اطلاعیه',
      )

      console.info(
        'NOTIFICATION_LATE_PUBLICATION_REJECTED=SUCCESS',
      )
    } finally {
      view.release()
    }
  })
})

describe('Notification inbox operation safety', () => {
  it('blocks duplicate reading before React rerenders', async () => {
    const view = setupInbox()

    try {
      await openInbox(view)

      const read = view.first.readNotification

      let operations!: Promise<void>[]

      act(() => {
        operations = [
          read(notification),
          read(notification),
        ]
      })

      await waitFor(() => {
        expect(view.readRequests).toBe(1)
      })

      await act(async () => {
        view.release()
        await Promise.all(operations)
      })

      expect(view.readRequests).toBe(1)
      expect(view.readAllRequests).toBe(0)

      await waitFor(() => {
        expect(view.first.unreadCount).toBe(0)
        expect(view.first.inboxMutating).toBe(false)
      })

      console.info(
        'NOTIFICATION_DUPLICATE_READ_BLOCKED=SUCCESS',
      )
    } finally {
      view.release()
    }
  })

  it('blocks conflicting operations across two bells in one tick', async () => {
    const view = setupInbox(true)

    try {
      await openInbox(view, true)

      const read = view.first.readNotification
      const readAll = view.second.readAll

      let operations!: Promise<void>[]

      act(() => {
        operations = [
          read(notification),
          readAll(),
        ]
      })

      await waitFor(() => {
        expect(view.readRequests).toBe(1)
      })

      await act(async () => {
        view.release()
        await Promise.all(operations)
      })

      expect(view.readRequests).toBe(1)
      expect(view.readAllRequests).toBe(0)

      await waitFor(() => {
        expect(view.first.unreadCount).toBe(0)
        expect(view.second.unreadCount).toBe(0)
      })

      console.info(
        'NOTIFICATION_CROSS_BELL_LOCK=SUCCESS',
      )
    } finally {
      view.release()
    }
  })

  it('removes panel listeners when unmounted while open', async () => {
    const view = setupInbox()

    const documentAdd = vi.spyOn(
      document,
      'addEventListener',
    )

    const documentRemove = vi.spyOn(
      document,
      'removeEventListener',
    )

    const windowAdd = vi.spyOn(
      window,
      'addEventListener',
    )

    const windowRemove = vi.spyOn(
      window,
      'removeEventListener',
    )

    try {
      await openInbox(view)

      const pointer = documentAdd.mock.calls.find(
        ([type]) => type === 'pointerdown',
      )

      const escape = documentAdd.mock.calls.find(
        ([type]) => type === 'keydown',
      )

      const resize = windowAdd.mock.calls.find(
        ([type]) => type === 'resize',
      )

      const scroll = windowAdd.mock.calls.find(
        ([type]) => type === 'scroll',
      )

      expect(pointer).toBeDefined()
      expect(escape).toBeDefined()
      expect(resize).toBeDefined()
      expect(scroll).toBeDefined()

      view.unmount()

      expect(documentRemove).toHaveBeenCalledWith(
        'pointerdown',
        pointer![1],
      )

      expect(documentRemove).toHaveBeenCalledWith(
        'keydown',
        escape![1],
      )

      expect(windowRemove).toHaveBeenCalledWith(
        'resize',
        resize![1],
      )

      expect(windowRemove).toHaveBeenCalledWith(
        'scroll',
        scroll![1],
        true,
      )

      console.info(
        'NOTIFICATION_PANEL_LISTENER_CLEANUP=SUCCESS',
      )
    } finally {
      view.release()

      documentAdd.mockRestore()
      documentRemove.mockRestore()
      windowAdd.mockRestore()
      windowRemove.mockRestore()
    }
  })
})
