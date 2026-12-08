import { act, screen, waitFor } from '@testing-library/react'
import {
  QueryClient,
  useQueryClient,
} from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import { useBranding } from '@/app/branding'
import {
  useSessionMutationScope,
} from '@/app/sessionMutationScope'

import {
  renderWithQueryClient,
} from '@tests/support/queryClient'

import {
  mockSubsidyFeature,
  renderWithBranding,
} from '@tests/support/featureFlags'

function createProbe() {
  let client!: QueryClient

  let scope!: ReturnType<
    typeof useSessionMutationScope
  >

  function Probe({
    label,
  }: {
    label: string
  }) {
    client = useQueryClient()
    scope = useSessionMutationScope()

    return <span>{label}</span>
  }

  return {
    Probe,
    getClient: () => client,
    getScope: () => scope,
  }
}

describe('Shared test render infrastructure', () => {
  it('preserves the query client across rerenders', () => {
    const probe = createProbe()
    const { Probe } = probe

    const view = renderWithQueryClient(
      <Probe label="initial" />,
    )

    expect(probe.getClient()).toBe(
      view.queryClient,
    )

    view.rerender(
      <Probe label="updated" />,
    )

    expect(
      screen.getByText('updated'),
    ).toBeInTheDocument()

    expect(probe.getClient()).toBe(
      view.queryClient,
    )

    console.info('TEST_RENDER_QUERY_CLIENT_PRESERVED=SUCCESS')
  })

  it('preserves the active session scope across rerenders', async () => {
    const probe = createProbe()
    const { Probe } = probe

    const view = renderWithQueryClient(
      <Probe label="initial" />,
    )

    const original = probe.getScope()

    expect(original).toBe(view.mutationScope)

    view.rerender(
      <Probe label="updated" />,
    )

    await act(async () => {
      await Promise.resolve()
    })

    expect(probe.getScope()).toBe(original)

    expect(original.isActive()).toBe(true)

    console.info('TEST_RENDER_SESSION_PRESERVED=SUCCESS')
  })

  it('retains cached data during rerender', () => {
    const probe = createProbe()
    const { Probe } = probe

    const view = renderWithQueryClient(
      <Probe label="initial" />,
    )

    const key = ['render-support-probe']

    const cached = {
      value: 42,
    }

    view.queryClient.setQueryData(
      key,
      cached,
    )

    view.rerender(
      <Probe label="updated" />,
    )

    expect(
      probe.getClient().getQueryData(key),
    ).toEqual(cached)

    console.info('TEST_RENDER_CACHE_PRESERVED=SUCCESS')
  })

  it('closes the session after real unmount', async () => {
    const view = renderWithQueryClient(
      <span>session probe</span>,
    )

    expect(
      view.mutationScope.isActive(),
    ).toBe(true)

    view.unmount()

    await act(async () => {
      await Promise.resolve()
    })

    expect(
      view.mutationScope.isActive(),
    ).toBe(false)

    console.info('TEST_RENDER_SESSION_CLEANUP=SUCCESS')
  })

  it('isolates independent render clients and sessions', async () => {
    const first = renderWithQueryClient(
      <span>first render</span>,
    )

    const second = renderWithQueryClient(
      <span>second render</span>,
    )

    expect(first.queryClient).not.toBe(
      second.queryClient,
    )

    expect(first.mutationScope).not.toBe(
      second.mutationScope,
    )

    const key = ['isolated-support-probe']

    first.queryClient.setQueryData(
      key,
      'private data',
    )

    expect(
      second.queryClient.getQueryData(key),
    ).toBeUndefined()

    first.unmount()

    await act(async () => {
      await Promise.resolve()
    })

    expect(
      first.mutationScope.isActive(),
    ).toBe(false)

    expect(
      second.mutationScope.isActive(),
    ).toBe(true)

    console.info('TEST_RENDER_INSTANCE_ISOLATION=SUCCESS')
  })

  it('preserves branding and feature flags across rerenders', async () => {
    mockSubsidyFeature(true)

    function Probe({
      label,
    }: {
      label: string
    }) {
      const branding = useBranding()

      return (
        <span>
          {label}:
          {String(
            branding.features.monthly_subsidy_enabled,
          )}
        </span>
      )
    }

    const view = renderWithBranding(
      <Probe label="initial" />,
    )

    await waitFor(() => {
      expect(
        screen.getByText('initial:true'),
      ).toBeInTheDocument()
    })

    view.rerender(
      <Probe label="updated" />,
    )

    expect(
      screen.getByText('updated:true'),
    ).toBeInTheDocument()

    expect(
      view.mutationScope.isActive(),
    ).toBe(true)

    console.info('TEST_RENDER_BRANDING_PRESERVED=SUCCESS')
  })
})
