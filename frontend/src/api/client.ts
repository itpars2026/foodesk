import axios from 'axios'
import { enterMaintenance } from '@/app/maintenance'

export class ApiError extends Error {
  status: number
  details: unknown

  constructor(status: number, details: unknown) {
    super(readableError(details))
    this.status = status
    this.details = details
  }
}

function readableError(details: unknown): string {
  if (typeof details === 'string') return details
  if (details && typeof details === 'object') {
    const values = Object.values(details as Record<string, unknown>).flatMap((value) =>
      Array.isArray(value) ? value : [value],
    )
    return values.map((value) => (typeof value === 'string' ? value : JSON.stringify(value))).join('، ')
  }
  return 'ارتباط با سرور انجام نشد. دوباره تلاش کنید.'
}

function csrfCookie(): string {
  return document.cookie
    .split('; ')
    .find((cookie) => cookie.startsWith('csrftoken='))
    ?.split('=')[1] ?? ''
}

export const apiClient = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
})

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (
      axios.isAxiosError(error) &&
      error.response?.status === 503 &&
      error.response.headers['x-foodesk-maintenance'] === '1'
    ) {
      enterMaintenance()

      return Promise.reject(
        new ApiError(503, 'سامانه در حال به‌روزرسانی است.'),
      )
    }

    return Promise.reject(error)
  },
)



export const SESSION_EXPIRED_EVENT = 'pi-food:session-expired'
export const RESERVATIONS_CHANGED_EVENT = 'pi-food:reservations-changed'

let sessionGeneration = 0

let sessionVerification: {
  generation: number
  promise: Promise<void>
} | null = null

export function advanceApiSessionGeneration(): void {
  sessionGeneration += 1
  sessionVerification = null
}

function verifySessionAfterAuthError(
  generation: number,
): Promise<void> {
  if (generation !== sessionGeneration) {
    return Promise.resolve()
  }

  if (sessionVerification?.generation === generation) {
    return sessionVerification.promise
  }

  const promise = apiClient
    .get('/auth/session')
    .then(({ data }: { data: unknown }) => {
      if (
        generation === sessionGeneration &&
        data &&
        typeof data === 'object' &&
        'authenticated' in data &&
        data.authenticated === false
      ) {
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
      }
    })
    .catch((error: unknown) => {
      if (
        generation === sessionGeneration &&
        axios.isAxiosError(error) &&
        [401, 403].includes(error.response?.status ?? 0)
      ) {
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
      }
    })
    .finally(() => {
      if (sessionVerification?.promise === promise) {
        sessionVerification = null
      }
    })

  sessionVerification = { generation, promise }

  return promise
}

export async function api<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const generation = sessionGeneration
  init.signal?.throwIfAborted()

  const method = (init.method ?? 'GET').toUpperCase()

  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')

  if (init.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }

  if (!['GET', 'HEAD', 'OPTIONS', 'TRACE'].includes(method)) {
    headers.set('X-CSRFToken', csrfCookie())
  }

  try {
    const response = await apiClient.request<T>({
      url: path,
      method,
      headers: Object.fromEntries(headers.entries()),
      data: init.body ?? undefined,
      signal: init.signal ?? undefined,
    })

    init.signal?.throwIfAborted()

    if (
      generation === sessionGeneration &&
      ['POST', 'PATCH', 'DELETE'].includes(method) &&
      /^\/reservations(?:\/\d+)?(?:\/cancel)?$/.test(path)
    ) {
      window.dispatchEvent(new Event(RESERVATIONS_CHANGED_EVENT))
    }

    if (response.status === 204) {
      return undefined as T
    }

    return response.data
  } catch (error) {
    if (axios.isAxiosError(error) && error.response) {
      if (
        [401, 403].includes(error.response.status) &&
        !path.startsWith('/auth/') &&
        generation === sessionGeneration &&
        !init.signal?.aborted
      ) {
        await verifySessionAfterAuthError(generation)
      }

      throw new ApiError(
        error.response.status,
        error.response.data ?? null,
      )
    }

    if (axios.isCancel(error)) {
      throw error
    }

    if (axios.isAxiosError(error)) {
      throw new ApiError(
        0,
        'اتصال به سرور برقرار نشد. وضعیت اینترنت را بررسی کنید.',
      )
    }

    throw error
  }
}
