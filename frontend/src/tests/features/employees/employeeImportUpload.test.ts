import { describe, expect, it, vi } from 'vitest'

import { api } from '@/api/client'
import { submitEmployeeImport } from '@/features/employees/api'

vi.mock('@/api/client', () => ({
  api: vi.fn(),
  apiClient: {},
}))

describe('Employee import upload contract', () => {
  it('sends the original workbook in multipart FormData', async () => {
    const file = new File(['test'], 'employees.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })

    const controller = new AbortController()

    const job = {
      id: '01a2783f-cf1b-79ef-954a-f047ac050290',
      status: 'pending',
    }

    const request = vi.mocked(api)

    request.mockResolvedValueOnce(job)

    const result = await submitEmployeeImport(
      file,
      controller.signal,
    )

    expect(request).toHaveBeenCalledTimes(1)

    const [path, options] = request.mock.calls[0]

    expect(path).toBe('/employee-imports')
    expect(options?.method).toBe('POST')
    expect(options?.signal).toBe(controller.signal)
    expect(options?.body).toBeInstanceOf(FormData)

    const body = options?.body as FormData
    const uploaded = body.get('file')

    expect(uploaded).toBeInstanceOf(File)
    expect(uploaded).toBe(file)

    expect((uploaded as File).name).toBe('employees.xlsx')
    expect((uploaded as File).size).toBe(4)
    expect((uploaded as File).type).toBe(file.type)

    expect(Array.from(body.keys())).toEqual(['file'])
    expect(result).toEqual(job)
  })
})
