import {
  QueryClient,
} from '@tanstack/react-query'

import {
  describe,
  expect,
  it,
} from 'vitest'

import {
  createSessionLock,
} from '@/app/sessionLock'

describe('Shared session lock', () => {
  it('blocks duplicate acquisitions within one client', () => {
    const lock = createSessionLock()
    const client = new QueryClient()

    const first = Symbol('first')
    const second = Symbol('second')

    expect(lock.isLocked(client)).toBe(false)
    expect(lock.acquire(client, first)).toBe(true)
    expect(lock.acquire(client, first)).toBe(false)
    expect(lock.acquire(client, second)).toBe(false)
    expect(lock.isLocked(client)).toBe(true)

    console.info('SHARED_LOCK_EXCLUSION=SUCCESS')
  })

  it('prevents a different owner from releasing a lock', () => {
    const lock = createSessionLock()
    const client = new QueryClient()

    const owner = {}
    const stranger = {}

    expect(lock.acquire(client, owner)).toBe(true)

    lock.release(client, stranger)

    expect(lock.isLocked(client)).toBe(true)

    lock.release(client, owner)

    expect(lock.isLocked(client)).toBe(false)

    console.info('SHARED_LOCK_OWNER_PROTECTION=SUCCESS')
  })

  it('allows another operation after the owner releases', () => {
    const lock = createSessionLock()
    const client = new QueryClient()

    const first = Symbol('first')
    const second = Symbol('second')

    expect(lock.acquire(client, first)).toBe(true)

    lock.release(client, first)

    expect(lock.acquire(client, second)).toBe(true)

    console.info('SHARED_LOCK_RELEASE_RECOVERY=SUCCESS')
  })

  it('isolates separate query clients', () => {
    const lock = createSessionLock()

    const firstClient = new QueryClient()
    const secondClient = new QueryClient()

    const first = Symbol('first')
    const second = Symbol('second')

    expect(lock.acquire(firstClient, first)).toBe(true)
    expect(lock.acquire(secondClient, second)).toBe(true)

    lock.release(firstClient, first)

    expect(lock.isLocked(firstClient)).toBe(false)
    expect(lock.isLocked(secondClient)).toBe(true)

    console.info('SHARED_LOCK_CLIENT_ISOLATION=SUCCESS')
  })

  it('keeps domain registries independent within one client', () => {
    const client = new QueryClient()

    const catalog = createSessionLock()
    const groups = createSessionLock()
    const profile = createSessionLock()

    const catalogOwner = Symbol('catalog')
    const groupOwner = Symbol('groups')
    const profileOwner = Symbol('profile')

    expect(
      catalog.acquire(client, catalogOwner),
    ).toBe(true)

    expect(
      groups.acquire(client, groupOwner),
    ).toBe(true)

    expect(
      profile.acquire(client, profileOwner),
    ).toBe(true)

    catalog.release(client, catalogOwner)

    expect(catalog.isLocked(client)).toBe(false)
    expect(groups.isLocked(client)).toBe(true)
    expect(profile.isLocked(client)).toBe(true)

    console.info('SHARED_LOCK_DOMAIN_ISOLATION=SUCCESS')
  })

  it('rejects a stale release token after reacquisition', () => {
    const lock = createSessionLock()
    const client = new QueryClient()

    const oldToken = Symbol('old')
    const newToken = Symbol('new')

    expect(lock.acquire(client, oldToken)).toBe(true)

    lock.release(client, oldToken)

    expect(lock.acquire(client, newToken)).toBe(true)

    lock.release(client, oldToken)

    expect(lock.isLocked(client)).toBe(true)

    lock.release(client, newToken)

    expect(lock.isLocked(client)).toBe(false)

    console.info('SHARED_LOCK_STALE_RELEASE_BLOCKED=SUCCESS')
  })
})
