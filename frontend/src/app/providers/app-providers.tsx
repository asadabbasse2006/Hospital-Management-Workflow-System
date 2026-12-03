import { QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import type { ReactNode } from 'react'

import { ThemeProvider } from './theme-provider'
import { AuthProvider } from '@/features/auth/auth-provider'
import { TooltipProvider } from '@/components/ui/tooltip'
import { queryClient } from './query-client'

/**
 * Root provider composition.
 *
 * Current: TanStack Query (+ devtools in development), theme, and the auth
 * context. AuthProvider is router-agnostic — it holds session state only;
 * navigation on login/logout/401 is handled by route-level consumers
 * (RequireAuth, LoginPage, useUnauthorizedRedirect).
 */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <TooltipProvider>{children}</TooltipProvider>
        </AuthProvider>
      </ThemeProvider>
      {import.meta.env.DEV && (
        <ReactQueryDevtools buttonPosition="bottom-right" />
      )}
    </QueryClientProvider>
  )
}
