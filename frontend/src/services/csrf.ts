import { apiClient } from './api-client'

/**
 * CSRF token store for the backend's session-based contract.
 *
 * Backend contract (app/modules/auth):
 * - The server issues a per-session CSRF token in the login response
 *   (`csrf_token`) and via `GET /api/v1/auth/csrf` → `{ "csrf_token": "..." }`.
 * - Every state-changing request must echo it in the `X-CSRF-Token` header.
 * - The token is kept in memory only — never localStorage/sessionStorage.
 *
 * The auth feature (Phase 2) is responsible for calling `setCsrfToken` after
 * login and `clearCsrfToken` on logout/session expiry.
 */

let csrfToken: string | null = null
let csrfPending: Promise<string> | null = null

export function getCsrfToken(): string | null {
  return csrfToken
}

export function setCsrfToken(token: string | null): void {
  csrfToken = token || null
}

export function clearCsrfToken(): void {
  csrfToken = null
}

interface CsrfResponse {
  csrf_token?: string
}

/**
 * Return the current CSRF token, fetching it from the backend when needed.
 * Requires an authenticated session — callers must handle 401s.
 */
export function ensureCsrfToken(): Promise<string> {
  if (csrfToken) return Promise.resolve(csrfToken)
  if (!csrfPending) {
    csrfPending = apiClient
      .get<CsrfResponse>('/auth/csrf', { skipCsrf: true })
      .then((response) => {
        const token = response.data?.csrf_token
        if (!token) {
          throw new Error('The server did not return a CSRF token.')
        }
        csrfToken = token
        return token
      })
      .finally(() => {
        csrfPending = null
      })
  }
  return csrfPending
}
