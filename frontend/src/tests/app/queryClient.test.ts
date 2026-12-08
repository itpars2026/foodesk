import { describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/app/queryClient'

describe('QueryClient infrastructure', () => {
  it('uses conservative query defaults', () => {
    const client = createQueryClient()

    expect(client.getDefaultOptions().queries).toMatchObject({
      staleTime: 0,
      gcTime: 300000,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    })
  })

  it('disables automatic mutation retries', () => {
    const client = createQueryClient()

    expect(client.getDefaultOptions().mutations).toMatchObject({
      retry: false,
    })
  })

  it('creates isolated cache instances', () => {
    const first = createQueryClient()
    const second = createQueryClient()

    first.setQueryData(['test'], 'private data')

    expect(first.getQueryData(['test'])).toBe('private data')
    expect(second.getQueryData(['test'])).toBeUndefined()

    first.clear()
    second.clear()
  })

  it('deduplicates concurrent requests with the same key', async () => {
    const client = createQueryClient()

    const queryFn = vi.fn(async () => 'result')

    const results = await Promise.all([
      client.fetchQuery({
        queryKey: ['deduplication'],
        queryFn,
      }),
      client.fetchQuery({
        queryKey: ['deduplication'],
        queryFn,
      }),
    ])

    expect(results).toEqual(['result', 'result'])
    expect(queryFn).toHaveBeenCalledTimes(1)

    client.clear()
  })

  it('reuses fresh cached data', async () => {
    const client = createQueryClient()

    const queryFn = vi.fn(async () => 'cached result')

    const options = {
      queryKey: ['fresh-data'],
      queryFn,
      staleTime: 60000,
    }

    await client.fetchQuery(options)
    await client.fetchQuery(options)

    expect(queryFn).toHaveBeenCalledTimes(1)

    client.clear()
  })

  it('does not retry failed queries', async () => {
    const client = createQueryClient()

    const queryFn = vi.fn(async () => {
      throw new Error('Request failed')
    })

    await expect(
      client.fetchQuery({
        queryKey: ['failed-request'],
        queryFn,
      }),
    ).rejects.toThrow('Request failed')

    expect(queryFn).toHaveBeenCalledTimes(1)

    client.clear()
  })
})
