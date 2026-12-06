import { queryOptions } from '@tanstack/react-query'

import { api } from '../api/client'

export type PublicBranding = {
  site_name: string
  site_name_en: string
  site_description: string
  logo_url: string | null
  favicon_url: string | null
  features: {
    monthly_subsidy_enabled: boolean
  }
}

export const DEFAULT_BRANDING: PublicBranding = {
  site_name: 'فودسک',
  site_name_en: 'Foodesk',
  site_description: 'سامانه رزرو غذای سازمانی',
  logo_url: null,
  favicon_url: null,
  features: {
    monthly_subsidy_enabled: false,
  },
}

export const brandingQueryKey = ['public', 'branding'] as const

export function normalizeBranding(
  result: PublicBranding,
): PublicBranding {
  return {
    site_name: result.site_name || DEFAULT_BRANDING.site_name,
    site_name_en: result.site_name_en || DEFAULT_BRANDING.site_name_en,
    site_description:
      result.site_description || DEFAULT_BRANDING.site_description,
    logo_url: result.logo_url || null,
    favicon_url: result.favicon_url || null,
    features: {
      monthly_subsidy_enabled:
        result.features?.monthly_subsidy_enabled === true,
    },
  }
}

export function brandingQueryOptions() {
  return queryOptions({
    queryKey: brandingQueryKey,
    queryFn: async ({ signal }) => {
      const result = await api<PublicBranding>('/config', { signal })
      return normalizeBranding(result)
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}
