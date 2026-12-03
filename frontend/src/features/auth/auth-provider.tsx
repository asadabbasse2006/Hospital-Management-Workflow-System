import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, type ReactNode } from 'react'

import { ApiError } from '@/services/api-client'
import { clearCsrfToken } from '@/services/csrf'
import { AuthContext, type AuthContextValue } from './auth-context'
import { fetchMe, login as loginRequest, logout as logoutRequest } from './auth-service'

const ME_QUERY_KEY = ['auth', 'me'] as const

/**
 * Central authentication state.
 *
 * Session bootstrap: a single `auth/me` query restores the session on app
 * start. React Query dedupes the fetch across StrictMode double-mounts and
 * shares the result with every consumer — no manual init flag needed.
 * Errored queries (incl. 401) refetch on next mount, so a stale "logged
 * out" cache self-heals.
 *
 * State lives in the query cache (single source of truth); login/logout
 * write it via setQueryData — no duplicated useState.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()

  const meQuery = useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: fetchMe,
    // Session validity doesn't go stale on its own; the 401 interceptor
    // handles mid-session expiry. Errored queries still refetch on mount.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const login = useCallback<AuthContextValue['login']>(
    async (username, password) => {
      const user = await loginRequest(username, password)
      queryClient.setQueryData(ME_QUERY_KEY, user)
    },
    [queryClient],
  )

  const logout = useCallback<AuthContextValue['logout']>(
    async () => {
      try {
        await logoutRequest()
      } catch (error) {
        // 401/403 means the session is already dead server-side (expired,
        // revoked, or CSRF token lost) — safe to clear locally. Anything
        // else (network, 5xx) means logout genuinely failed: keep state.
        if (
          error instanceof ApiError &&
          (error.status === 401 || error.status === 403)
        ) {
          clearCsrfToken()
        } else {
          throw error
        }
      }
      // Patient/visit data is user-scoped (e.g. Doctors see only their own
      // patients) — drop every non-auth query on session end so a different
      // user on a shared workstation never sees the previous user's data.
      // The auth/me query itself is preserved (clearing it would trigger a
      // refetch and resurrect the session).
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      })
      queryClient.setQueryData(ME_QUERY_KEY, null)
    },
    [queryClient],
  )

  const expireSession = useCallback<AuthContextValue['expireSession']>(
    () => {
      clearCsrfToken()
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      })
      queryClient.setQueryData(ME_QUERY_KEY, null)
    },
    [queryClient],
  )

  const value: AuthContextValue = {
    user: meQuery.data ?? null,
    isAuthenticated: meQuery.isSuccess && meQuery.data !== null,
    isLoading: meQuery.isPending,
    login,
    logout,
    expireSession,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
