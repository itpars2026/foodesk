import { api, apiClient } from '@/api/client'

export type Employee = {
  id: number
  personnel_number: string
  first_name: string
  last_name: string
  building_number: string | null
  department_number: string | null
  is_active: boolean
  must_change_password: boolean
}

export type EmployeeCapabilities = {
  can_edit: boolean
  can_reset_password: boolean
  can_manage_viewer_role: boolean
  can_manage_groups?: boolean
}

export type EmployeeSearchResult = Employee & {
  roles: string[]
  capabilities: EmployeeCapabilities
}

export type EmployeeSearchPage = {
  next: string | null
  previous: string | null
  results: EmployeeSearchResult[]
}

export type EmployeeUpdate = Partial<{
  first_name: string
  last_name: string
  building_number: string
  department_number: string
  is_active: boolean
}>

export type EmployeePasswordReset = {
  new_password: string
  confirm_password: string
}

export type EmployeeViewerRoleResponse = {
  id: number
  roles: string[]
}

// Only use the opaque cursor; never send credentials to a server-provided URL.
export function employeePageCursor(link: string | null): string | undefined {
  if (link === null) return undefined

  const cursors = new URL(link, window.location.origin).searchParams.getAll('cursor')
  if (cursors.length !== 1 || !cursors[0]) {
    throw new Error('Invalid employee pagination cursor')
  }

  return cursors[0]
}

export function searchEmployees(
  query: string,
  cursor?: string,
  signal?: AbortSignal,
): Promise<EmployeeSearchPage> {
  const params = new URLSearchParams({ q: query.trim(), limit: '20' })
  if (cursor !== undefined) params.set('cursor', cursor)

  return api<EmployeeSearchPage>(`/employees/search?${params}`, { signal })
}

export function updateEmployee(
  id: number,
  payload: EmployeeUpdate,
  signal?: AbortSignal,
): Promise<Employee> {
  return api<Employee>(`/employees/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
    signal,
  })
}

export function resetEmployeePassword(
  id: number,
  payload: EmployeePasswordReset,
  signal?: AbortSignal,
): Promise<void> {
  return api<void>(`/employees/${id}/reset-password`, {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  })
}

export function updateEmployeeViewerRole(
  id: number,
  enabled: boolean,
  signal?: AbortSignal,
): Promise<EmployeeViewerRoleResponse> {
  return api<EmployeeViewerRoleResponse>(`/employees/${id}/viewer-role`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
    signal,
  })
}

export type EmployeeGroup = {
  id: number
  name: string
  selected: boolean
  removable: boolean
}

export type EmployeeGroupsResponse = { id: number; groups: EmployeeGroup[] }
export type EmployeeGroupChanges = { add_group_ids: number[]; remove_group_ids: number[] }

export function getEmployeeGroups(id: number, signal?: AbortSignal): Promise<EmployeeGroupsResponse> {
  return api<EmployeeGroupsResponse>(`/employees/${id}/groups`, { signal })
}

export function updateEmployeeGroups(id: number, payload: EmployeeGroupChanges, signal?: AbortSignal): Promise<EmployeeGroupsResponse> {
  return api<EmployeeGroupsResponse>(`/employees/${id}/groups`, {
    method: 'PATCH', body: JSON.stringify(payload), signal,
  })
}

export type EmployeeImportStatus = 'pending' | 'processing' | 'completed' | 'failed'

export type EmployeeImportJob = {
  id: string
  status: EmployeeImportStatus
  total_rows: number
  processed_rows: number
  errors: string[]
  created_at: string
  started_at: string | null
  finished_at: string | null
}

export type EmployeeImportPage = {
  count: number
  next: string | null
  previous: string | null
  results: EmployeeImportJob[]
}

export function isActiveEmployeeImport(job: EmployeeImportJob): boolean {
  return job.status === 'pending' || job.status === 'processing'
}

export function listEmployeeImports(page: number, signal?: AbortSignal): Promise<EmployeeImportPage> {
  return api<EmployeeImportPage>(`/employee-imports?page=${page}`, { signal })
}

export function submitEmployeeImport(file: File, signal?: AbortSignal): Promise<EmployeeImportJob> {
  const body = new FormData()
  body.append('file', file)
  return api<EmployeeImportJob>('/employee-imports', { method: 'POST', body, signal })
}

export async function downloadEmployeeImportTemplate(signal?: AbortSignal): Promise<Blob> {
  const response = await apiClient.get<Blob>('/employee-imports/template', { responseType: 'blob', signal })
  signal?.throwIfAborted()
  return response.data
}
