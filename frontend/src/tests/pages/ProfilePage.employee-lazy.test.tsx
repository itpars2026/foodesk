import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import ProfilePage from '@/pages/ProfilePage'
import type { User } from '@/api/types'
import { server } from '@tests/support/server'
import { renderWithQueryClient } from '@tests/support/queryClient'

const { loadPanel } = vi.hoisted(() => ({ loadPanel: vi.fn<() => Promise<void>>() }))

vi.mock('@/features/employees/components/EmployeeManagementPanel', async () => {
  await loadPanel()
  return { default: () => <div>پنل آزمایشی</div> }
})

const actor: User = {
  id: 1, username: '1001', first_name: '', last_name: '', is_active: true,
  is_superuser: false, must_change_password: false, roles: ['hrFood'],
  permissions: ['core.view_customuser'],
}

describe('lazy employee management', () => {
  it('loads only on permitted expansion and isolates a rejected chunk from the profile', async () => {
    let rejectLoad!: (reason: Error) => void
    loadPanel.mockImplementation(() => new Promise<void>((_resolve, reject) => {
      rejectLoad = reject
    }))
    const searchRequests = vi.fn()
    server.use(
      http.get('*/api/v1/auth/profile', () => HttpResponse.json({ personnel_number: '1001', building: 1, building_number: '21', department: 1, department_number: '107' })),
      http.get('*/api/v1/auth/profile-options', () => HttpResponse.json({ buildings: [{ id: 1, number: '21' }], departments: [{ id: 1, number: '107' }] })),
      http.get('*/api/v1/employees/search', () => {
        searchRequests()
        return HttpResponse.json({ next: null, previous: null, results: [] })
      }),
    )
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { rerender } = renderWithQueryClient(<ProfilePage user={{ ...actor, roles: ['Viewer'], permissions: [] }} />)
      await screen.findByRole('button', { name: 'اطلاعات پروفایل' })
      expect(screen.queryByRole('button', { name: 'مدیریت کاربران' })).not.toBeInTheDocument()
      expect(loadPanel).not.toHaveBeenCalled()

      rerender(<ProfilePage user={actor} />)
      const trigger = await screen.findByRole('button', { name: 'مدیریت کاربران' })
      expect(loadPanel).not.toHaveBeenCalled()
      const user = userEvent.setup()
      await user.click(trigger)
      expect(await screen.findByText('در حال بارگذاری مدیریت کاربران…')).toBeInTheDocument()
      await waitFor(() => expect(loadPanel).toHaveBeenCalledTimes(1))
      expect(searchRequests).not.toHaveBeenCalled()

      await act(async () => { rejectLoad(new Error('Failed to fetch dynamically imported module')) })
      expect(await screen.findByText(/بارگذاری بخش مدیریت کاربران امکان‌پذیر نیست/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'بارگذاری مجدد صفحه' })).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'پروفایل' })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'تغییر رمز عبور' }))
      expect(screen.getByRole('region', { name: 'تغییر رمز عبور' })).toBeInTheDocument()
      expect(screen.queryByText(/بارگذاری بخش مدیریت کاربران امکان‌پذیر نیست/)).not.toBeInTheDocument()
      expect(searchRequests).not.toHaveBeenCalled()
    } finally {
      consoleError.mockRestore()
    }
  })
})
