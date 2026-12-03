import { RootLayout } from '@/app/layouts/root-layout'

/**
 * Routed application root. Renders the shell layout; child routes fill the
 * layout's <Outlet/>. Providers (Query, future Auth) are mounted above the
 * router in main.tsx / app/providers.
 */
export default function App() {
  return <RootLayout />
}
