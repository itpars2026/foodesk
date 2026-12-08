import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import {
  BrandingProvider,
  useBranding,
} from '@/app/branding'

import {
  brandingQueryKey,
  brandingQueryOptions,
  DEFAULT_BRANDING,
  normalizeBranding,
} from '@/app/brandingQuery'

import { createQueryClient } from '@/app/queryClient'
import { renderWithQueryClient } from '@tests/support/queryClient'
import { server } from '@tests/support/server'

const BRANDING = {
  site_name: 'سامانه آزمایشی',
  site_name_en: 'Test Foodesk',
  site_description: 'توضیحات آزمایشی',
  logo_url: '/media/logo.webp',
  favicon_url: '/media/favicon.webp',
  features: {
    monthly_subsidy_enabled: true,
  },
}

function BrandingConsumer() {
  const branding = useBranding()

  return (
    <>
      <span data-testid="site-name">
        {branding.site_name}
      </span>

      <span data-testid="subsidy-status">
        {String(branding.features.monthly_subsidy_enabled)}
      </span>
    </>
  )
}

describe('Branding query', () => {
  it('uses a public query key', () => {
    expect(brandingQueryKey).toEqual(['public', 'branding'])
  })

  it('normalizes empty branding values', () => {
    const result = normalizeBranding({
      site_name: '',
      site_name_en: '',
      site_description: '',
      logo_url: '',
      favicon_url: '',
      features: {
        monthly_subsidy_enabled: false,
      },
    })

    expect(result).toEqual(DEFAULT_BRANDING)
  })

  it('keeps the subsidy feature disabled when missing', () => {
    const result = normalizeBranding({
      ...BRANDING,
      features: {
        monthly_subsidy_enabled: undefined,
      },
    } as unknown as typeof BRANDING)

    expect(result.features.monthly_subsidy_enabled).toBe(false)
  })

  it('only enables subsidy for an explicit boolean true', () => {
    const result = normalizeBranding({
      ...BRANDING,
      features: {
        monthly_subsidy_enabled: 'true',
      },
    } as unknown as typeof BRANDING)

    expect(result.features.monthly_subsidy_enabled).toBe(false)
  })

  it('loads public branding and exposes the feature flag', async () => {
    server.use(
      http.get('*/api/v1/config', () =>
        HttpResponse.json(BRANDING),
      ),
    )

    renderWithQueryClient(
      <BrandingProvider>
        <BrandingConsumer />
      </BrandingProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('site-name'))
        .toHaveTextContent(BRANDING.site_name)

      expect(screen.getByTestId('subsidy-status'))
        .toHaveTextContent('true')
    })
  })

  it('preserves default branding when the API fails', async () => {
    server.use(
      http.get('*/api/v1/config', () =>
        HttpResponse.json(
          { detail: 'Unavailable' },
          { status: 503 },
        ),
      ),
    )

    const { queryClient } = renderWithQueryClient(
      <BrandingProvider>
        <BrandingConsumer />
      </BrandingProvider>,
    )

    await waitFor(() => {
      expect(
        queryClient.getQueryState(brandingQueryKey)?.status,
      ).toBe('error')
    })

    expect(screen.getByTestId('site-name'))
      .toHaveTextContent(DEFAULT_BRANDING.site_name)

    expect(screen.getByTestId('subsidy-status'))
      .toHaveTextContent('false')
  })

  it('reuses fresh branding without another API request', async () => {
    let requests = 0

    server.use(
      http.get('*/api/v1/config', () => {
        requests += 1
        return HttpResponse.json(BRANDING)
      }),
    )

    const client = createQueryClient()

    try {
      const first = await client.fetchQuery(brandingQueryOptions())
      const second = await client.fetchQuery(brandingQueryOptions())

      expect(first).toEqual(BRANDING)
      expect(second).toEqual(BRANDING)
      expect(requests).toBe(1)
    } finally {
      client.clear()
    }
  })

  it('updates browser metadata from the loaded branding', async () => {
    const originalTitle = document.title

    const description = document.createElement('meta')
    description.name = 'description'

    const favicon = document.createElement('link')
    favicon.rel = 'icon'
    favicon.type = 'image/png'

    document.head.append(description, favicon)

    server.use(
      http.get('*/api/v1/config', () =>
        HttpResponse.json(BRANDING),
      ),
    )

    try {
      renderWithQueryClient(
        <BrandingProvider>
          <BrandingConsumer />
        </BrandingProvider>,
      )

      await waitFor(() => {
        expect(document.title).toBe(
          `${BRANDING.site_name} | ${BRANDING.site_description}`,
        )

        expect(description.content)
          .toBe(BRANDING.site_description)

        expect(favicon.getAttribute('href'))
          .toBe(BRANDING.favicon_url)

        expect(favicon.hasAttribute('type')).toBe(false)
      })
    } finally {
      description.remove()
      favicon.remove()
      document.title = originalTitle
    }
  })
})
