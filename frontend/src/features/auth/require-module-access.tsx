import type { ReactNode } from 'react'

import type { BackendRole } from '@/components/layout/navigation'
import { useAuth } from './use-auth'
import { AccessDeniedPage } from './access-denied-page'

export interface RequireModuleAccessProps {
  /** Verified role allowlist from the nav config. Empty = auth-only. */
  roles: BackendRole[]
  children: ReactNode
}

/**
 * Presentation-layer route gate for module placeholders. Renders
 * <AccessDeniedPage/> when the signed-in role is outside the verified
 * allowlist; passes through for allowed roles and for routes with no
 * verified module (empty allowlist → authentication only, per contract).
 *
 * NOT a security boundary — backend endpoint dependencies enforce real
 * authorization on every request.
 */
export function RequireModuleAccess({ roles, children }: RequireModuleAccessProps) {
  const { user } = useAuth()

  if (
    roles.length > 0 &&
    user &&
    !(roles as readonly string[]).includes(user.role)
  ) {
    return <AccessDeniedPage />
  }

  return <>{children}</>
}
