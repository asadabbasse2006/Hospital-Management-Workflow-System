import { createContext } from 'react'

import type { UserPublic } from './auth-service'

export interface AuthContextValue {
  /** Authenticated user, or null when logged out / session invalid. */
  user: UserPublic | null
  isAuthenticated: boolean
  /** True while the initial /auth/me session check is in flight. */
  isLoading: boolean
  /** POST /auth/login; resolves with the user on success, throws ApiError. */
  login: (username: string, password: string) => Promise<void>
  /** POST /auth/logout; throws on unexpected failure (state stays intact). */
  logout: () => Promise<void>
  /**
   * Local-only session invalidation (no API call). Used by the axios 401
   * bridge when any protected request reports an expired session.
   */
  expireSession: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
