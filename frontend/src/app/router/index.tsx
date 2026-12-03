import { createBrowserRouter, type RouteObject } from 'react-router-dom'

import App from '@/App'
import { NAV_GROUPS, rolesForPath } from '@/components/layout/navigation'
import { DesignSystemPage } from '@/features/design-system/design-system-page'
import { DashboardPage } from '@/features/dashboard/dashboard-page'
import { LoginPage } from '@/features/auth/login-page'
import { RequireAuth } from '@/features/auth/require-auth'
import { RequireModuleAccess } from '@/features/auth/require-module-access'
import { PatientDirectoryPage } from '@/features/patients/patient-directory-page'
import { RegisterPatientPage } from '@/features/patients/register-patient-page'
import { VisitQueuePage } from '@/features/patients/visit-queue-page'
import { NotFoundPage } from '@/components/common/not-found-page'
import { PlaceholderPage } from '@/features/placeholder/placeholder-page'

/**
 * Central route table.
 *
 * /login is intentionally outside the app shell (App → RootLayout) — it
 * renders standalone. Everything else sits behind <RequireAuth/> as a
 * pathless layout route: while the session bootstrap runs a loading state
 * shows, unauthenticated users redirect to /login with their destination
 * preserved in location state, and the catch-all 404 stays behind auth
 * like every other protected route.
 *
 * Navigation entries without an implemented module get a real route backed
 * by <PlaceholderPage/> (generated from the nav config below) so links,
 * breadcrumbs, and deep URLs behave consistently. When a module is built,
 * replace its generated entry with the real page component.
 */
const placeholderRoutes: RouteObject[] = NAV_GROUPS.flatMap((group) =>
  group.items
    .filter(
      (item) =>
        item.to !== '/' && item.to !== '/patients' && item.to !== '/visits',
    )
    .map((item) => ({
      path: item.to.replace(/^\//, ''),
      // Presentation gate only: roles with no verified access see
      // AccessDeniedPage; empty allowlists stay auth-only. The backend
      // remains the real authorization boundary.
      element: (
        <RequireModuleAccess roles={item.roles}>
          <PlaceholderPage title={item.label} group={group.label} />
        </RequireModuleAccess>
      ),
    })),
)

// Printing Assistant has no verified dashboard endpoint — '/' shows the
// access-denied page for that role (contract §5).
const dashboardRoles = rolesForPath('/') ?? []

export const routes: RouteObject[] = [
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/',
    element: <App />,
    children: [
      {
        element: <RequireAuth />,
        children: [
          {
            index: true,
            element: (
              <RequireModuleAccess roles={dashboardRoles}>
                <DashboardPage />
              </RequireModuleAccess>
            ),
          },
          {
            path: 'patients',
            element: (
              <RequireModuleAccess roles={rolesForPath('/patients') ?? []}>
                <PatientDirectoryPage />
              </RequireModuleAccess>
            ),
          },
          {
            // Registration is Receptionist/Admin only (contract §1) —
            // narrower than the directory's role set.
            path: 'patients/register',
            element: (
              <RequireModuleAccess roles={['Admin', 'Receptionist']}>
                <RegisterPatientPage />
              </RequireModuleAccess>
            ),
          },
          {
            // Visit queue is role-scoped server-side (contract §4) — the
            // nav allowlist is presentation-only; backend stays authoritative.
            path: 'visits',
            element: (
              <RequireModuleAccess roles={rolesForPath('/visits') ?? []}>
                <VisitQueuePage />
              </RequireModuleAccess>
            ),
          },
          {
            path: 'design-system',
            element: <DesignSystemPage />,
          },
          ...placeholderRoutes,
          {
            // Catch-all inside the shell so 404s keep the app chrome.
            path: '*',
            element: <NotFoundPage />,
          },
        ],
      },
    ],
  },
]

export const router = createBrowserRouter(routes)
