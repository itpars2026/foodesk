import {
  createContext,
  useContext,
  useEffect,
} from 'react'
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'

import {
  brandingQueryOptions,
  DEFAULT_BRANDING,
} from './brandingQuery'
import type { PublicBranding } from './brandingQuery'

export { DEFAULT_BRANDING } from './brandingQuery'
export type { PublicBranding } from './brandingQuery'

const BrandingContext =
  createContext<PublicBranding>(DEFAULT_BRANDING)

export function useBranding(): PublicBranding {
  return useContext(BrandingContext)
}

export function BrandingProvider({
  children,
}: {
  children: ReactNode
}) {
  const { data } = useQuery(brandingQueryOptions())

  const branding = data ?? DEFAULT_BRANDING

  useEffect(() => {
    document.title =
      `${branding.site_name} | ${branding.site_description}`

    const description = document.querySelector<HTMLMetaElement>(
      'meta[name="description"]',
    )

    if (description) {
      description.content = branding.site_description
    }

    const favicon = document.querySelector<HTMLLinkElement>(
      'link[rel="icon"]',
    )

    if (favicon && branding.favicon_url) {
      favicon.href = branding.favicon_url
      favicon.removeAttribute('type')
    }
  }, [branding])

  return (
    <BrandingContext.Provider value={branding}>
      {children}
    </BrandingContext.Provider>
  )
}
