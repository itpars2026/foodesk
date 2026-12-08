import { describe, expect, it } from 'vitest'

import { queryKeys } from '@/app/queryKeys'
import { profileQueries } from '@/features/profile/queries'

describe('Profile query policies', () => {
  it('uses the shared private profile key', () => {
    expect(
      profileQueries.details().queryKey,
    ).toEqual(queryKeys.profile.details)
  })

  it('always treats profile details as stale', () => {
    expect(
      profileQueries.details().staleTime,
    ).toBe(0)
  })

  it('separates profile options from profile details', () => {
    expect(
      profileQueries.options().queryKey,
    ).not.toEqual(
      profileQueries.details().queryKey,
    )
  })

  it('caches profile options for five minutes', () => {
    expect(
      profileQueries.options().staleTime,
    ).toBe(300000)
  })
})
