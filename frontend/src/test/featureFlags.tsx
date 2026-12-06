import type { ReactElement } from 'react'
import { renderWithQueryClient } from './queryClient'
import { HttpResponse, http } from 'msw'

import { BrandingProvider } from '../app/branding'
import { server } from './server'

export function mockSubsidyFeature(enabled: boolean) {
  server.use(
    http.get('*/api/v1/config', () =>
      HttpResponse.json({
        site_name: 'فودسک',
        site_name_en: 'Foodesk',
        site_description: 'سامانه رزرو غذای سازمانی',
        logo_url: null,
        favicon_url: null,
        features: {
          monthly_subsidy_enabled: enabled,
        },
      }),
    ),
  )
}

export function renderWithBranding(element: ReactElement) {
  return renderWithQueryClient(
    <BrandingProvider>
      {element}
    </BrandingProvider>,
  )
}
