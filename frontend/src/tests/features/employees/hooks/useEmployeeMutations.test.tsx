import { act } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import * as employeeApi from '@/features/employees/api'
import { useEmployeeMutations } from '@/features/employees/hooks/useEmployeeMutations'
import { renderWithQueryClient } from '@tests/support/queryClient'

const employee: employeeApi.Employee = {
  id: 2,
  personnel_number: '1405002',
  first_name: 'Ali',
  last_name: 'Test',
  building_number: null,
  department_number: null,
  is_active: true,
  must_change_password: false,
}

function setup() {
  let first!: ReturnType<typeof useEmployeeMutations>
  let second!: ReturnType<typeof useEmployeeMutations>
  function Probe() {
    first = useEmployeeMutations()
    second = useEmployeeMutations()
    return null
  }
  const view = renderWithQueryClient(<Probe />)
  return {
    ...view,
    get first() { return first },
    get second() { return second },
  }
}

afterEach(() => vi.restoreAllMocks())

describe('employee mutation hook', () => {
  it('updates employee fields and invalidates search data without merging partial responses', async () => {
    const api = vi.spyOn(employeeApi, 'updateEmployee').mockResolvedValue(employee)
    const view = setup()
    const key = queryKeys.employees.search('Ali')
    view.queryClient.setQueryData(key, { pages: [], pageParams: [] })
    await act(async () => {
      expect(await view.first.update(2, { is_active: false })).toBe('saved')
    })
    expect(api).toHaveBeenCalledWith(2, { is_active: false }, view.mutationScope.signal)
    expect(view.queryClient.getQueryData(key)).toBeUndefined()
    expect(view.first.busy).toBe(false)
  })

  it('resets passwords without retaining variables in the mutation cache', async () => {
    const api = vi.spyOn(employeeApi, 'resetEmployeePassword').mockResolvedValue(undefined)
    const view = setup()
    const payload = { new_password: 'Test-only!42', confirm_password: 'Test-only!42' }
    await act(async () => {
      expect(await view.first.resetPassword(2, payload)).toBe('saved')
    })
    expect(api).toHaveBeenCalledWith(2, payload, view.mutationScope.signal)
    expect(view.queryClient.getMutationCache().getAll()).toHaveLength(0)
  })

  it('removes Viewer explicitly and refreshes group data', async () => {
    const api = vi.spyOn(employeeApi, 'updateEmployeeViewerRole').mockResolvedValue({ id: 2, roles: ['Employee'] })
    const view = setup()
    const invalidate = vi.spyOn(view.queryClient, 'invalidateQueries')
    await act(async () => {
      expect(await view.first.setViewerRole(2, false)).toBe('saved')
    })
    expect(api).toHaveBeenCalledWith(2, false, view.mutationScope.signal)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.groups.all })
  })

  it('blocks overlapping operations across hook instances and releases the lock', async () => {
    let resolve!: (value: employeeApi.Employee) => void
    vi.spyOn(employeeApi, 'updateEmployee').mockImplementation(() => new Promise(resolveResponse => { resolve = resolveResponse }))
    const role = vi.spyOn(employeeApi, 'updateEmployeeViewerRole').mockResolvedValue({ id: 2, roles: ['Employee'] })
    const view = setup()
    let pending!: ReturnType<typeof view.first.update>
    act(() => { pending = view.first.update(2, { is_active: false }) })
    expect(view.first.busy).toBe(true)
    await act(async () => {
      expect(await view.second.setViewerRole(2, false)).toBe('busy')
      expect(role).not.toHaveBeenCalled()
      resolve(employee)
      expect(await pending).toBe('saved')
      expect(await view.second.setViewerRole(2, false)).toBe('saved')
    })
    expect(role).toHaveBeenCalledTimes(1)
  })

  it('propagates errors without retry and refreshes potentially stale search data', async () => {
    const api = vi.spyOn(employeeApi, 'updateEmployee').mockRejectedValue(new Error('Rejected'))
    const view = setup()
    const reset = vi.spyOn(view.queryClient, 'resetQueries')
    await act(async () => {
      await expect(view.first.update(2, { is_active: false })).rejects.toThrow('Rejected')
    })
    expect(api).toHaveBeenCalledTimes(1)
    expect(reset).toHaveBeenCalledWith({ queryKey: queryKeys.employees.searchRoot })
    expect(view.first.busy).toBe(false)
  })

  it('ignores late responses after session closure and does not refresh the old cache', async () => {
    let resolve!: (value: employeeApi.Employee) => void
    const api = vi.spyOn(employeeApi, 'updateEmployee').mockImplementation(() => new Promise(resolveResponse => { resolve = resolveResponse }))
    const view = setup()
    const reset = vi.spyOn(view.queryClient, 'resetQueries')
    await act(async () => {
      const pending = view.first.update(2, { is_active: false })
      view.mutationScope.close()
      resolve(employee)
      expect(await pending).toBe('inactive')
      expect(await view.first.update(2, { is_active: true })).toBe('inactive')
    })
    expect(view.mutationScope.signal.aborted).toBe(true)
    expect(api).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()
  })
})
