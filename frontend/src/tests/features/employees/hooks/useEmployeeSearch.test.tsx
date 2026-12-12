import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { SessionQueryProvider } from '@/app/sessionQueryProvider'
import * as employeeApi from '@/features/employees/api'
import type { EmployeeSearchPage } from '@/features/employees/api'
import { useEmployeeSearch } from '@/features/employees/hooks/useEmployeeSearch'
import { createTestQueryClient } from '@tests/support/queryClient'

function page(id: number, next: string | null = null): EmployeeSearchPage {
  return {
    next,
    previous: null,
    results: [{
      id,
      personnel_number: String(id),
      first_name: 'Ali',
      last_name: 'Test',
      building_number: null,
      department_number: null,
      is_active: true,
      must_change_password: false,
      roles: ['Employee'],
      capabilities: { can_edit: true, can_reset_password: true, can_manage_viewer_role: true },
    }],
  }
}

const clients: QueryClient[] = []
function setup(search = '', enabled = true) {
  const client = createTestQueryClient()
  clients.push(client)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return renderHook(({ search, enabled }) => useEmployeeSearch(search, enabled), {
    initialProps: { search, enabled }, wrapper,
  })
}

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear())
  vi.restoreAllMocks()
})

describe('employee search hook', () => {
  it('does not request empty or disabled searches', () => {
    const request = vi.spyOn(employeeApi, 'searchEmployees').mockResolvedValue(page(1))
    const view = setup('')
    view.rerender({ search: 'Ali', enabled: false })
    expect(view.result.current.results).toEqual([])
    expect(request).not.toHaveBeenCalled()
  })

  it('debounces rapid typing and sends only the final trimmed search', async () => {
    const request = vi.spyOn(employeeApi, 'searchEmployees').mockResolvedValue(page(1))
    const view = setup()
    view.rerender({ search: 'ع', enabled: true })
    view.rerender({ search: 'عل', enabled: true })
    view.rerender({ search: ' علی ', enabled: true })
    expect(view.result.current.searchPending).toBe(true)
    expect(request).not.toHaveBeenCalled()
    await waitFor(() => expect(view.result.current.ready).toBe(true))
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith('علی', undefined, expect.any(AbortSignal))
  })

  it('hides previous results immediately when the search changes', async () => {
    vi.spyOn(employeeApi, 'searchEmployees').mockResolvedValueOnce(page(1)).mockResolvedValueOnce(page(2))
    const view = setup('Ali')
    await waitFor(() => expect(view.result.current.results[0]?.id).toBe(1))
    view.rerender({ search: 'Reza', enabled: true })
    expect(view.result.current.results).toEqual([])
    expect(view.result.current.ready).toBe(false)
    await waitFor(() => expect(view.result.current.results[0]?.id).toBe(2))
  })

  it('aborts an obsolete request on search change', async () => {
    let obsolete: AbortSignal | undefined
    vi.spyOn(employeeApi, 'searchEmployees').mockImplementation((q, _cursor, signal) => {
      if (q !== 'Ali') return Promise.resolve(page(2))
      obsolete = signal
      return new Promise<EmployeeSearchPage>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    })
    const view = setup('Ali')
    await waitFor(() => expect(obsolete).toBeDefined())
    view.rerender({ search: 'Reza', enabled: true })
    await waitFor(() => expect(obsolete?.aborted).toBe(true))
    await waitFor(() => expect(view.result.current.results[0]?.id).toBe(2))
  })

  it('appends cursor pages and stops at the last page', async () => {
    const request = vi.spyOn(employeeApi, 'searchEmployees')
      .mockResolvedValueOnce(page(1, '?cursor=a%2Bb%3D'))
      .mockResolvedValueOnce(page(2))
    const view = setup('Ali')
    await waitFor(() => expect(view.result.current.ready).toBe(true))
    expect(view.result.current.hasNextPage).toBe(true)
    await act(async () => { await view.result.current.loadMore() })
    await waitFor(() => expect(view.result.current.results.map((e) => e.id)).toEqual([1, 2]))
    expect(request).toHaveBeenLastCalledWith('Ali', 'a+b=', expect.any(AbortSignal))
    expect(view.result.current.hasNextPage).toBe(false)
    await act(async () => { await view.result.current.loadMore() })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('reports malformed pagination as a query error', async () => {
    vi.spyOn(employeeApi, 'searchEmployees').mockResolvedValue(page(1, '?cursor='))
    const view = setup('Ali')
    await waitFor(() => expect(view.result.current.error).toContain('Invalid employee pagination cursor'))
    expect(view.result.current.results).toEqual([])
    expect(view.result.current.hasNextPage).toBe(false)
  })

  it('rejects oversized searches without sending a request', () => {
    const request = vi.spyOn(employeeApi, 'searchEmployees').mockResolvedValue(page(1))
    const view = setup('a'.repeat(101))
    expect(view.result.current.invalidSearch).toBe(true)
    expect(request).not.toHaveBeenCalled()
  })

  it('isolates employee results across authenticated users and clears on logout', async () => {
    vi.spyOn(employeeApi, 'searchEmployees').mockResolvedValueOnce(page(1)).mockResolvedValueOnce(page(2))
    const captured: QueryClient[] = []
    function Probe() {
      const client = useQueryClient()
      const search = useEmployeeSearch('Ali', true)
      return <button type="button" onClick={() => captured.push(client)}>{search.results.map((e) => e.id).join(',') || 'empty'}</button>
    }
    const view = render(<SessionQueryProvider userId={1}><Probe /></SessionQueryProvider>)
    const first = await screen.findByRole('button', { name: '1' })
    first.click()
    view.rerender(<SessionQueryProvider userId={2}><Probe /></SessionQueryProvider>)
    expect(screen.queryByRole('button', { name: '1' })).not.toBeInTheDocument()
    const second = await screen.findByRole('button', { name: '2' })
    second.click()
    expect(captured[0]).not.toBe(captured[1])
    await waitFor(() => expect(captured[0].getQueryData(queryKeys.employees.search('Ali'))).toBeUndefined())
    view.unmount()
    await waitFor(() => expect(captured[1].getQueryCache().getAll()).toHaveLength(0))
  })
})
