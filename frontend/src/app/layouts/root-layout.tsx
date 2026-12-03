import { useState } from 'react'
import { Outlet } from 'react-router-dom'

import { SidebarNav } from '@/components/layout/sidebar-nav'
import { TopNavbar } from '@/components/layout/top-navbar'
import { useUnauthorizedRedirect } from '@/features/auth/use-unauthorized-redirect'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

const COLLAPSED_KEY = 'hwms-sidebar-collapsed'

function initialCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Application shell: persistent desktop sidebar (collapsible), sticky top
 * navbar with breadcrumbs, and a mobile Sheet drawer below the `lg`
 * breakpoint. All module screens render inside <Outlet/>.
 */
export function RootLayout() {
  const [collapsed, setCollapsed] = useState(initialCollapsed)
  const [mobileOpen, setMobileOpen] = useState(false)

  // Any 401 from a protected API call expires the session and returns to
  // /login. Registered for the shell's lifetime; /login sits outside this
  // layout so the handler is absent there (auth endpoints are exempt anyway).
  useUnauthorizedRedirect()

  const toggleSidebar = () => {
    setCollapsed((c) => {
      const next = !c
      try {
        window.localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0')
      } catch {
        // storage unavailable (private mode) — state still toggles
      }
      return next
    })
  }

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Skip link — first focusable element, jumps to main content */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-md"
      >
        Skip to content
      </a>

      {/* Desktop sidebar — persistent rail, collapses to icons */}
      <aside
        className={cn(
          'sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 ease-in-out lg:flex',
          collapsed ? 'w-[4.5rem]' : 'w-64',
        )}
      >
        <SidebarNav collapsed={collapsed} />
      </aside>

      {/* Mobile navigation — slide-out sheet */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          side="left"
          className="w-72 max-w-[85vw] gap-0 border-sidebar-border bg-sidebar p-0 sm:max-w-72"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Navigation</SheetTitle>
            <SheetDescription>Primary application navigation</SheetDescription>
          </SheetHeader>
          <SidebarNav onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      {/* Content column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopNavbar
          collapsed={collapsed}
          onToggleSidebar={toggleSidebar}
          onMenuClick={() => setMobileOpen(true)}
        />
        <main
          id="main-content"
          tabIndex={-1}
          className="min-w-0 flex-1 p-4 outline-none md:p-6"
        >
          <Outlet />
        </main>
      </div>
    </div>
  )
}
