import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'
import NotificationManagement from '@/features/notifications/components/NotificationManagement'

const base = '*/api/v1/notifications'

function setupManagement() {
  const requests = {
    session: 0,
    roles: 0,
    create: 0,
  }

  const payloads: unknown[] = []

  server.use(
    http.get('*/api/v1/auth/session', () => {
      requests.session += 1

      return HttpResponse.json({
        id: 1,
        username: 'test-user',
        is_superuser: false,
      })
    }),

    http.get(`${base}/manage/roles`, () => {
      requests.roles += 1

      return HttpResponse.json([
        { name: 'Employee' },
        { name: 'hrFood' },
        { name: 'Viewer' },
      ])
    }),

    http.post(`${base}/manage`, async ({ request }) => {
      requests.create += 1
      const payload = await request.json() as {
        title: string
      }

      payloads.push(payload)

      return HttpResponse.json({
        id: 51,
        title: payload.title,
        recipient_count: 25,
        send_to_all: true,
        role_names: [],
      }, { status: 201 })
    }),
  )

  return { requests, payloads }
}

async function openManagement(isSuperAdmin = true) {
  const user = userEvent.setup()

  const view = renderWithQueryClient(
    <NotificationManagement isSuperAdmin={isSuperAdmin} />,
  )

  await user.click(
    screen.getByText('مدیریت اعلان‌ها'),
  )

  await screen.findByLabelText('عنوان اعلان')

  return { user, ...view }
}

describe('NotificationManagement integration', () => {
  it('loads available roles for a super administrator', async () => {
    const { requests } = setupManagement()
    const { user } = await openManagement()

    await user.click(
      screen.getByLabelText('نقش‌های مشخص'),
    )

    expect(
      screen.getByLabelText('کارمند'),
    ).toBeInTheDocument()

    expect(
      screen.getByLabelText('مسئول تغذیه'),
    ).toBeInTheDocument()

    expect(
      screen.getByLabelText('مشاهده‌گر'),
    ).toBeInTheDocument()

    expect(requests.roles).toBe(1)
  })

  it('does not request roles for a non-super administrator', async () => {
    const { requests } = setupManagement()

    await openManagement(false)

    expect(
      screen.queryByLabelText('نقش‌های مشخص'),
    ).not.toBeInTheDocument()

    expect(requests.roles).toBe(0)
  })

  it('publishes a broadcast without role_names', async () => {
    const { requests, payloads } = setupManagement()
    const { user } = await openManagement(false)

    await user.type(
      screen.getByLabelText('عنوان اعلان'),
      'اطلاعیه آزمایشی',
    )

    await user.type(
      screen.getByLabelText('متن اعلان'),
      'متن اطلاعیه',
    )

    await user.click(
      screen.getByRole('button', {
        name: 'ثبت و انتشار اعلان',
      }),
    )

    await screen.findByText(/با موفقیت برای/)

    expect(requests.create).toBe(1)

    expect(payloads).toEqual([{
      title: 'اطلاعیه آزمایشی',
      message: 'متن اطلاعیه',
      notification_type: 'info',
      send_to_all: true,
    }])

    expect(
      screen.getByLabelText('عنوان اعلان'),
    ).toHaveValue('')
  })

  it('publishes only to selected roles', async () => {
    const { payloads, requests } = setupManagement()
    const { user } = await openManagement()

    await user.type(
      screen.getByLabelText('عنوان اعلان'),
      'هشدار سازمانی',
    )

    await user.type(
      screen.getByLabelText('متن اعلان'),
      'متن هشدار',
    )

    await user.selectOptions(
      screen.getByLabelText('نوع اعلان'),
      'warning',
    )

    await user.click(
      screen.getByLabelText('نقش‌های مشخص'),
    )

    const submit = screen.getByRole('button', {
      name: 'ثبت و انتشار اعلان',
    })

    expect(submit).toBeDisabled()

    await user.click(
      screen.getByLabelText('کارمند'),
    )

    await user.click(
      screen.getByLabelText('مشاهده‌گر'),
    )

    await user.click(submit)

    await screen.findByText(/با موفقیت برای/)

    expect(requests.create).toBe(1)

    expect(payloads).toEqual([{
      title: 'هشدار سازمانی',
      message: 'متن هشدار',
      notification_type: 'warning',
      send_to_all: false,
      role_names: ['Employee', 'Viewer'],
    }])
  })

  it('blocks publication when loading roles fails', async () => {
    const { requests } = setupManagement()

    server.use(
      http.get(`${base}/manage/roles`, () =>
        HttpResponse.json(
          { detail: 'Temporary server error' },
          { status: 503 },
        ),
      ),
    )

    const user = userEvent.setup()

    renderWithQueryClient(
      <NotificationManagement isSuperAdmin={true} />,
    )

    await user.click(
      screen.getByText('مدیریت اعلان‌ها'),
    )

    await screen.findByText(
      /اطلاعات دسترسی بارگذاری نشد/,
    )

    expect(
      screen.queryByRole('button', {
        name: 'ثبت و انتشار اعلان',
      }),
    ).not.toBeInTheDocument()

    expect(requests.create).toBe(0)
  })

  it('preserves form values when publication fails', async () => {
    setupManagement()

    let requests = 0

    server.use(
      http.post(`${base}/manage`, () => {
        requests += 1

        return HttpResponse.json(
          { detail: 'Temporary server error' },
          { status: 503 },
        )
      }),
    )

    const { user } = await openManagement(false)

    await user.type(
      screen.getByLabelText('عنوان اعلان'),
      'اطلاعیه ناموفق',
    )

    await user.type(
      screen.getByLabelText('متن اعلان'),
      'متن اطلاعیه',
    )

    const submit = screen.getByRole('button', {
      name: 'ثبت و انتشار اعلان',
    })

    await user.click(submit)

    await waitFor(() => {
      expect(requests).toBe(1)
      expect(submit).toBeEnabled()
    })

    expect(
      screen.getByLabelText('عنوان اعلان'),
    ).toHaveValue('اطلاعیه ناموفق')

    expect(
      screen.getByLabelText('متن اعلان'),
    ).toHaveValue('متن اطلاعیه')

    expect(
      screen.queryByText(/با موفقیت برای/),
    ).not.toBeInTheDocument()
  })
})


describe('Notification session request efficiency', () => {
  for (const isSuperAdmin of [true, false]) {
    it(`does not request session again for superuser=${isSuperAdmin}`, async () => {
      const { requests } = setupManagement()

      await openManagement(isSuperAdmin)

      expect(requests.session).toBe(0)
      expect(requests.roles).toBe(isSuperAdmin ? 1 : 0)

      console.info(
        'OPTIMIZED_NOTIFICATION_MANAGEMENT=' +
        JSON.stringify({
          isSuperAdmin,
          ...requests,
        }),
      )
    })
  }
})
