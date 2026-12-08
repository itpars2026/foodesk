import { describe, expect, it, vi } from 'vitest'

import { deferred } from '@tests/support/deferred'

describe('Shared deferred promise', () => {
  it('remains pending until explicitly resolved', async () => {
    const operation = deferred()
    const completed = vi.fn()

    const observed = operation.promise.then(completed)

    await Promise.resolve()

    expect(completed).not.toHaveBeenCalled()

    operation.resolve()

    await observed

    expect(completed).toHaveBeenCalledTimes(1)

    console.info('TEST_DEFERRED_PENDING_CONTROL=SUCCESS')
  })

  it('preserves the exact typed resolution value', async () => {
    const operation = deferred<{
      id: number
      active: boolean
    }>()

    const value = {
      id: 42,
      active: true,
    }

    operation.resolve(value)

    await expect(
      operation.promise,
    ).resolves.toBe(value)

    console.info('TEST_DEFERRED_TYPED_VALUE=SUCCESS')
  })

  it('preserves the original rejection reason', async () => {
    const operation = deferred()
    const error = new Error('Controlled failure')

    const assertion = expect(
      operation.promise,
    ).rejects.toBe(error)

    operation.reject(error)

    await assertion

    console.info('TEST_DEFERRED_REJECTION=SUCCESS')
  })

  it('provides release as an alias of resolve', async () => {
    const operation = deferred()

    expect(operation.release).toBe(
      operation.resolve,
    )

    operation.release()

    await expect(
      operation.promise,
    ).resolves.toBeUndefined()

    console.info('TEST_DEFERRED_RELEASE_COMPATIBILITY=SUCCESS')
  })

  it('keeps independent deferred operations isolated', async () => {
    const first = deferred<number>()
    const second = deferred<number>()

    const secondCompleted = vi.fn()

    const observed = second.promise.then(
      secondCompleted,
    )

    first.resolve(1)

    await expect(first.promise).resolves.toBe(1)

    expect(secondCompleted).not.toHaveBeenCalled()

    second.resolve(2)

    await observed

    expect(secondCompleted).toHaveBeenCalledExactlyOnceWith(2)

    console.info('TEST_DEFERRED_INSTANCE_ISOLATION=SUCCESS')
  })

  it('preserves the first settled value', async () => {
    const operation = deferred<number>()

    operation.resolve(10)
    operation.resolve(20)
    operation.reject(new Error('Late rejection'))

    await expect(
      operation.promise,
    ).resolves.toBe(10)

    console.info('TEST_DEFERRED_SETTLEMENT_STABILITY=SUCCESS')
  })
})
