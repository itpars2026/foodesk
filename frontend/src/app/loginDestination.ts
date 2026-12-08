import { normalizePath } from './routePaths'

export const LOGIN_REDIRECT_KEY = 'foodesk:login-redirect'

const ALLOWED_DESTINATIONS = new Set([
  '/reservations',
  '/history',
  '/reports',
  '/catalog',
  '/menus',
  '/profile',
  '/management/groups',
])

export function validDestination(value: unknown): string | null {
  if (typeof value !== 'string') return null

  const normalized = normalizePath(value)

  return ALLOWED_DESTINATIONS.has(normalized)
    ? normalized
    : null
}

function readDestination(): string | null {
  try {
    return validDestination(
      window.sessionStorage.getItem(LOGIN_REDIRECT_KEY),
    )
  } catch {
    // Destination persistence is optional.
    return null
  }
}

export function saveDestination(path: string): void {
  const destination = validDestination(path)

  if (!destination) return

  try {
    window.sessionStorage.setItem(
      LOGIN_REDIRECT_KEY,
      destination,
    )
  } catch {
    // Authentication must continue without storage.
  }
}

export function requestedDestination(fallback: string): string {
  return (
    readDestination() ??
    validDestination(fallback) ??
    '/reservations'
  )
}

export function clearDestination(): void {
  try {
    window.sessionStorage.removeItem(LOGIN_REDIRECT_KEY)
  } catch {
    // Storage failure must not interrupt authentication.
  }
}
