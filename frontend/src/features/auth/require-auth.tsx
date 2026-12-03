import { Navigate, Outlet, useLocation } from 'react-router-dom'

import { LoadingState } from '@/components/common/loading-state'
import { useAuth } from './use-auth'

/**
 * Protected-route guard. While the session bootstrap is in flight a loading
 * state is shown; unauthenticated users are redirected to /login with the
 * intended destination preserved in location state for post-login return.
 */
export function RequireAuth() {
  const { isAuthenticated, isLoading } = useAuth()
  const location = useLocation()

  if (isLoading) {
    return <LoadingState label="Restoring session…" className="min-h-[60vh]" />
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        state={{ from: location.pathname + location.search }}
        replace
      />
    )
  }

  return <Outlet />
}
