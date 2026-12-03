import { useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'

import { setUnauthorizedHandler } from '@/services/api-client'
import { useAuth } from './use-auth'

/**
 * Registers the axios 401 handler for the lifetime of the app shell.
 *
 * Any protected API call that returns 401 means the session died
 * server-side: clear local auth state + CSRF token and return to /login,
 * preserving the current path so the user can come back after re-auth.
 * Auth endpoints are already exempt inside the interceptor, so login
 * failures never reach this handler — no redirect loops.
 */
export function useUnauthorizedRedirect() {
  const { expireSession } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    setUnauthorizedHandler(() => {
      expireSession()
      navigate('/login', {
        replace: true,
        state: { from: location.pathname + location.search },
      })
    })
    return () => setUnauthorizedHandler(() => {})
  }, [expireSession, navigate, location.pathname, location.search])
}
