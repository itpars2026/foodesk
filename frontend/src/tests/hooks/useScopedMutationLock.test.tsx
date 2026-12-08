import {
  fireEvent,
  screen,
} from '@testing-library/react'

import {
  describe,
  expect,
  it,
} from 'vitest'

import {
  renderWithQueryClient,
} from '@tests/support/queryClient'

import {
  useCatalogMutationLock,
} from '@/features/catalog/hooks/useCatalogMutationLock'

import {
  useGroupMutationLock,
} from '@/features/groups/hooks/useGroupMutationLock'

import {
  useProfileSubmissionGuard,
} from '@/features/profile/hooks/useProfileSubmissionGuard'

function DomainProbe() {
  const catalog = useCatalogMutationLock()
  const groups = useGroupMutationLock()
  const profile = useProfileSubmissionGuard()

  return (
    <button
      type="button"
      onClick={() => {
        const catalogAcquired = catalog.acquire()
        const groupsAcquired = groups.acquire()
        const releaseProfile =
          profile.beginSubmission()

        try {
          expect(catalogAcquired).toBe(true)
          expect(groupsAcquired).toBe(true)
          expect(releaseProfile).not.toBeNull()

          expect(catalog.acquire()).toBe(false)
          expect(groups.acquire()).toBe(false)
          expect(profile.beginSubmission()).toBeNull()

          console.info(
            'MUTATION_ADAPTER_DOMAIN_ISOLATION=SUCCESS',
          )
        } finally {
          if (catalogAcquired) catalog.release()
          if (groupsAcquired) groups.release()

          releaseProfile?.()
        }
      }}
    >
      Check domain locks
    </button>
  )
}

describe('Mutation lock domain adapters', () => {
  it('allows independent domains to acquire simultaneously', () => {
    renderWithQueryClient(<DomainProbe />)

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Check domain locks',
      }),
    )
  })
})
