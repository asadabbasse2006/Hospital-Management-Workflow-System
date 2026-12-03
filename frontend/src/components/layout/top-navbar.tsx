import {
  Bell,
  Menu,
  Moon,
  PanelLeft,
  Sun,
  UserRound,
} from 'lucide-react'

import { AppBreadcrumbs } from '@/components/layout/app-breadcrumbs'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTheme } from '@/hooks/use-theme'
import { useAuth } from '@/features/auth/use-auth'
import { ApiError } from '@/services/api-client'

function initialsOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  const first = parts[0]?.[0] ?? ''
  const last = parts.length > 1 ? parts[parts.length - 1][0] : ''
  return (first + last).toUpperCase() || 'U'
}

export interface TopNavbarProps {
  /** Opens the mobile navigation sheet (< lg). */
  onMenuClick: () => void
  /** Toggles the desktop sidebar rail (>= lg). */
  collapsed: boolean
  onToggleSidebar: () => void
}

/**
 * Sticky top bar: mobile menu button, desktop sidebar toggle, route
 * breadcrumbs, notifications placeholder, theme toggle, and the signed-in
 * user's menu with a working logout.
 */
export function TopNavbar({
  onMenuClick,
  collapsed,
  onToggleSidebar,
}: TopNavbarProps) {
  const { isDark, toggle } = useTheme()
  const { user, logout } = useAuth()

  const displayName = user?.full_name?.trim() || 'Signed in'
  const roleLabel = user?.role ?? ''

  async function handleLogout() {
    try {
      // On success the auth state clears and RequireAuth redirects to
      // /login automatically — no manual navigation needed here.
      await logout()
    } catch (error) {
      // Unexpected failure (network/5xx): the session is still valid, so
      // the user remains signed in — logout genuinely did not happen.
      // Log status only; never tokens or credentials.
      console.error(
        'Logout failed:',
        error instanceof ApiError ? `HTTP ${error.status}` : 'network error',
      )
    }
  }

  return (
    <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center gap-1 border-b border-border bg-card/95 px-3 backdrop-blur sm:gap-2 sm:px-4">
      {/* Mobile menu */}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="lg:hidden"
        onClick={onMenuClick}
        aria-label="Open navigation menu"
      >
        <Menu aria-hidden />
      </Button>

      {/* Desktop sidebar toggle */}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="hidden lg:inline-flex"
        onClick={onToggleSidebar}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-expanded={!collapsed}
      >
        <PanelLeft aria-hidden />
      </Button>

      {/* Route breadcrumbs */}
      <AppBreadcrumbs className="min-w-0 flex-1" />

      {/* Notifications — placeholder entry point, no real data */}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Notifications"
        title="Notifications"
      >
        <span className="relative">
          <Bell aria-hidden />
          <span
            aria-hidden
            className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-muted-foreground/50"
          />
        </span>
      </Button>

      {/* Theme toggle */}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={toggle}
        aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        aria-pressed={isDark}
      >
        {isDark ? <Sun aria-hidden /> : <Moon aria-hidden />}
      </Button>

      {/* User menu — fictional display data, no auth wiring */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-2 px-2"
            aria-label="User menu"
          >
            <Avatar className="size-6">
              <AvatarFallback className="bg-primary text-[10px] font-semibold text-primary-foreground">
                {initialsOf(displayName)}
              </AvatarFallback>
            </Avatar>
            <span className="hidden max-w-36 truncate text-sm font-medium md:inline">
              {displayName}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2 text-sm font-medium">
              <UserRound aria-hidden className="size-4" />
              {displayName}
            </span>
            {roleLabel && (
              <span className="text-xs font-normal text-muted-foreground">
                {roleLabel}
              </span>
            )}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem>Profile</DropdownMenuItem>
          <DropdownMenuItem>Settings</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void handleLogout()}>
            Log out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
