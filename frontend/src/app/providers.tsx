import { useState } from 'react'
import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'

import { BrandingProvider } from './branding'
import { createQueryClient } from './queryClient'

export function AppProviders({
  children,
}: {
  children: ReactNode
}) {
  const [queryClient] = useState(createQueryClient)

  return (
    <QueryClientProvider client={queryClient}>
      <BrandingProvider>
        {children}
      </BrandingProvider>
    </QueryClientProvider>
  )
}
