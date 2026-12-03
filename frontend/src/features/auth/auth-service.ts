import { apiClient } from '@/services/api-client'
import { clearCsrfToken, ensureCsrfToken, setCsrfToken } from '@/services/csrf'

/**
 * Typed client for the backend auth contract
 * (app/modules/auth/router.py + schemas.py — see
 * docs/authentication-integration-contract.md).
 *
 * The session itself lives in an HttpOnly cookie managed by the browser —
 * nothing here reads, stores, or forwards it. The CSRF token returned at
 * login is held in memory only (services/csrf.ts).
 */

/** Exact shape of app/modules/auth/schemas.py::UserPublic. */
export interface UserPublic {
  id: number
  username: string
  full_name: string
  role: string
  department_id: number | null
}

interface LoginResponse {
  user: UserPublic
  csrf_token: string
}

/**
 * POST /api/v1/auth/login — public endpoint, no CSRF required (no session
 * exists yet). On success the per-session CSRF token is stored in memory.
 * Throws ApiError(401) with the generic "Invalid username or password."
 * detail for every credential failure.
 */
export async function login(
  username: string,
  password: string,
): Promise<UserPublic> {
  const response = await apiClient.post<LoginResponse>('/auth/login', {
    username,
    password,
  })
  setCsrfToken(response.data.csrf_token)
  return response.data.user
}

/**
 * GET /api/v1/auth/me — session bootstrap/validation. Throws ApiError(401)
 * when unauthenticated; callers treat that as "no session", not an error.
 */
export async function fetchMe(): Promise<UserPublic> {
  const response = await apiClient.get<UserPublic>('/auth/me')
  return response.data
}

/**
 * POST /api/v1/auth/logout — requires the session CSRF token. The token may
 * be absent from memory after a page refresh, so it is fetched first via
 * GET /auth/csrf (itself session-authenticated). On success the local token
 * is cleared; on failure it is left untouched so a live session keeps
 * working.
 */
export async function logout(): Promise<void> {
  await ensureCsrfToken()
  await apiClient.post('/auth/logout')
  clearCsrfToken()
}
