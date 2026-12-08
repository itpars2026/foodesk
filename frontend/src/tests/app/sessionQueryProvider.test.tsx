import { StrictMode, useEffect } from 'react'
import { render, waitFor } from '@testing-library/react'
import {
  QueryClientProvider,
  useQueryClient,
} from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/app/queryClient'
import { SessionQueryProvider } from '@/app/sessionQueryProvider'

function CaptureClient({
  onClient,
}: {
  onClient: (client: QueryClient) => void
}) {
  const client = useQueryClient()

  useEffect(() => {
    onClient(client)
  }, [client, onClient])

  return null
}

describe('Session query isolation', () => {
  it('uses a private client instead of the public client', () => {
    const publicClient = createQueryClient()
    const capture = vi.fn<(client: QueryClient) => void>()

    const view = render(
      <QueryClientProvider client={publicClient}>
        <SessionQueryProvider userId={1}>
          <CaptureClient onClient={capture} />
        </SessionQueryProvider>
      </QueryClientProvider>,
    )

    const privateClient = capture.mock.calls[0][0]

    expect(privateClient).not.toBe(publicClient)

    view.unmount()
    publicClient.clear()
  })

  it('preserves cache during the same authenticated session', () => {
    const capture = vi.fn<(client: QueryClient) => void>()

    const view = render(
      <SessionQueryProvider userId={1}>
        <CaptureClient onClient={capture} />
      </SessionQueryProvider>,
    )

    const client = capture.mock.calls[0][0]
    client.setQueryData(['wallet'], 50000)

    view.rerender(
      <SessionQueryProvider userId={1}>
        <CaptureClient onClient={capture} />
        <span>Another page</span>
      </SessionQueryProvider>,
    )

    expect(capture).toHaveBeenCalledTimes(1)
    expect(client.getQueryData(['wallet'])).toBe(50000)

    view.unmount()
  })

  it('clears private cache when the session is removed', async () => {
    const capture = vi.fn<(client: QueryClient) => void>()

    const view = render(
      <SessionQueryProvider userId={1}>
        <CaptureClient onClient={capture} />
      </SessionQueryProvider>,
    )

    const client = capture.mock.calls[0][0]

    client.setQueryData(['reservations'], ['private reservation'])

    view.unmount()

    await waitFor(() => {
      expect(
        client.getQueryData(['reservations']),
      ).toBeUndefined()
    })

    expect(client.getQueryCache().getAll()).toHaveLength(0)
  })

  it('isolates different authenticated users', async () => {
    const capture = vi.fn<(client: QueryClient) => void>()

    const view = render(
      <SessionQueryProvider userId={1}>
        <CaptureClient onClient={capture} />
      </SessionQueryProvider>,
    )

    const first = capture.mock.calls[0][0]

    first.setQueryData(['profile'], {
      personnel_number: '1001',
    })

    view.rerender(
      <SessionQueryProvider userId={2}>
        <CaptureClient onClient={capture} />
      </SessionQueryProvider>,
    )

    const second = capture.mock.calls[1][0]

    expect(second).not.toBe(first)
    expect(second.getQueryData(['profile'])).toBeUndefined()
    await waitFor(() => {
      expect(first.getQueryCache().getAll()).toHaveLength(0)
    })

    view.unmount()
  })

  it('creates a new cache when the same user logs in again', () => {
    const capture = vi.fn<(client: QueryClient) => void>()

    const firstView = render(
      <SessionQueryProvider userId={1}>
        <CaptureClient onClient={capture} />
      </SessionQueryProvider>,
    )

    const first = capture.mock.calls[0][0]

    first.setQueryData(['history'], ['private history'])

    firstView.unmount()

    const secondView = render(
      <SessionQueryProvider userId={1}>
        <CaptureClient onClient={capture} />
      </SessionQueryProvider>,
    )

    const second = capture.mock.calls[1][0]

    expect(second).not.toBe(first)
    expect(second.getQueryData(['history'])).toBeUndefined()

    secondView.unmount()
  })

  it('cancels pending queries when the session ends', async () => {
    const capture = vi.fn<(client: QueryClient) => void>()

    const view = render(
      <SessionQueryProvider userId={1}>
        <CaptureClient onClient={capture} />
      </SessionQueryProvider>,
    )

    const client = capture.mock.calls[0][0]
    const onAbort = vi.fn()

    const request = client.fetchQuery({
      queryKey: ['private-request'],
      queryFn: ({ signal }) =>
        new Promise<string>((_, reject) => {
          signal.addEventListener('abort', () => {
            onAbort()
            reject(new Error('Aborted'))
          }, { once: true })
        }),
    })

    const settled = Promise.allSettled([request])

    view.unmount()

    const results = await settled

    expect(onAbort).toHaveBeenCalledTimes(1)
    expect(results[0].status).toBe('rejected')
    expect(client.getQueryCache().getAll()).toHaveLength(0)
  })

  it('preserves cache during StrictMode effect replay', async () => {
    let captured: QueryClient | undefined

    const capture = (client: QueryClient) => {
      if (!captured) {
        captured = client
        client.setQueryData(['strict-mode'], 'preserved')
      }
    }

    const view = render(
      <StrictMode>
        <SessionQueryProvider userId={1}>
          <CaptureClient onClient={capture} />
        </SessionQueryProvider>
      </StrictMode>,
    )

    await Promise.resolve()

    expect(captured).toBeDefined()
    expect(
      captured?.getQueryData(['strict-mode']),
    ).toBe('preserved')

    view.unmount()

    await waitFor(() => {
      expect(captured?.getQueryCache().getAll()).toHaveLength(0)
    })
  })

})
