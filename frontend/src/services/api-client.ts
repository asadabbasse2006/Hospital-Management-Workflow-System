import axios, {
  AxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios'

import { env } from '@/lib/env'
import { getCsrfToken } from './csrf'

/**
 * Centralized HTTP client for the FastAPI backend.
 *
 * Backend contract (app/modules/auth, app/main.py):
 * - Session auth uses an HttpOnly cookie → `withCredentials: true` is required
 *   for cross-origin credentialed requests (CORS allows credentials).
 * - CSRF: state-changing requests must send the `X-CSRF-Token` header with the
 *   per-session token (see services/csrf.ts). No JWT is used.
 * - Error bodies are `{ "detail": string | ValidationError[] }`.
 */

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Skip the automatic X-CSRF-Token header (e.g. the /auth/csrf fetch). */
    skipCsrf?: boolean
    /** Internal: marks a request that already went through the 401 handler. */
    __unauthorizedHandled?: boolean
  }
}

/** Normalized API error surfaced to callers. */
export class ApiError extends Error {
  readonly status: number
  readonly detail: unknown

  constructor(status: number, message: string, detail?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

function describeErrorBody(data: unknown, status: number): string {
  if (data && typeof data === 'object') {
    const detail = (data as { detail?: unknown }).detail
    if (typeof detail === 'string' && detail) return detail
    if (Array.isArray(detail) && detail.length > 0) {
      return detail
        .map((item) => {
          const loc = Array.isArray(item?.loc) ? item.loc.slice(1).join('.') : ''
          const msg = typeof item?.msg === 'string' ? item.msg : 'invalid'
          return loc ? `${loc}: ${msg}` : msg
        })
        .join(' ')
    }
  }
  return `Request failed (${status}).`
}

/**
 * Called once per 401 response. The auth feature (Phase 2) registers a handler
 * that redirects to the login screen — kept as an integration point so this
 * module stays auth-agnostic for now.
 */
type UnauthorizedHandler = () => void
let unauthorizedHandler: UnauthorizedHandler = () => {}

export function setUnauthorizedHandler(handler: UnauthorizedHandler): void {
  unauthorizedHandler = handler
}

const SAFE_METHODS = new Set(['get', 'head', 'options'])

function isAuthEndpoint(url: string | undefined): boolean {
  return typeof url === 'string' && url.includes('/auth/')
}

export const apiClient: AxiosInstance = axios.create({
  baseURL: env.apiBaseUrl,
  withCredentials: true,
  headers: { Accept: 'application/json' },
  timeout: 30_000,
})

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const method = (config.method ?? 'get').toLowerCase()
  if (!SAFE_METHODS.has(method) && !config.skipCsrf) {
    const token = getCsrfToken()
    if (token) {
      config.headers.set('X-CSRF-Token', token)
    }
  }
  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    const status = error.response?.status ?? 0
    const config = error.config as
      | (AxiosRequestConfig & { __unauthorizedHandled?: boolean })
      | undefined

    // 401 handling: notify once, never retry — prevents redirect/retry loops.
    // Auth endpoints are exempt so login failures surface as normal errors.
    if (
      status === 401 &&
      config &&
      !config.__unauthorizedHandled &&
      !isAuthEndpoint(config.url)
    ) {
      config.__unauthorizedHandled = true
      unauthorizedHandler()
    }

    const message = describeErrorBody(error.response?.data, status)
    return Promise.reject(
      new ApiError(status, message, error.response?.data),
    )
  },
)
