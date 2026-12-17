/**
 * The one API client. Every request to the backend goes through `api`.
 * Paths are relative to `/api`, which Vite proxies in development and Nginx in production.
 */

import { useUiStore } from '@/stores/ui-store'

const API_PREFIX = '/api'

export class ApiError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(status: number, body: unknown) {
    super(`Request failed with status ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

/** A proxy error page is HTML, not JSON: keep it as text so the caller still gets an ApiError. */
function parseBody(text: string): unknown {
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

type Method ='GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

async function request<T>(
  method: Method,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`${API_PREFIX}${path}`, {
    method,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      // Mails the request sends (confirmation, reset, invitation) use the screen's language.
      'Accept-Language': useUiStore.getState().locale,
      // A FormData body sets its own multipart Content-Type, with the boundary.
      ...(body === undefined || body instanceof FormData
        ? {}
        : { 'Content-Type': 'application/json' }),
    },
    body:
      body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    signal,
  })

  const data = parseBody(await response.text())

  if (!response.ok) {
    throw new ApiError(response.status, data)
  }
  return data as T
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) =>
    request<T>('GET', path, undefined, signal),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
  /** `multipart/form-data`, for file uploads (product photos). */
  upload: <T>(path: string, form: FormData) => request<T>('POST', path, form),
}
