import type {
  QueryClient,
} from '@tanstack/react-query'

export function createSessionLock() {
  const owners =
    new WeakMap<QueryClient, object | symbol>()

  return {
    isLocked(client: QueryClient): boolean {
      return owners.has(client)
    },

    acquire(
      client: QueryClient,
      owner: object | symbol,
    ): boolean {
      if (owners.has(client)) {
        return false
      }

      owners.set(client, owner)

      return true
    },

    release(
      client: QueryClient,
      owner: object | symbol,
    ): void {
      if (owners.get(client) === owner) {
        owners.delete(client)
      }
    },
  }
}

export type SessionLock =
  ReturnType<typeof createSessionLock>
