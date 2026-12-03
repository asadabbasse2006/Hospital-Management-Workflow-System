import { Activity } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'

import { navGroupsForRole } from '@/components/layout/navigation'
import { useAuth } from '@/features/auth/use-auth'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export interface SidebarNavProps {
  /** Icon-only mode for the desktop rail. */
  collapsed?: boolean
  /** Called after a nav item is activated (used to close the mobile sheet). */
  onNavigate?: () => void
}

const LINK_BASE =
  'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring'

function navLinkClass(isActive: boolean, collapsed?: boolean) {
  return cn(
    LINK_BASE,
    collapsed && 'justify-center px-2',
    isActive
      ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
      : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
  )
}

/** Exact match for '/', prefix match for module routes (nested pages keep
 *  their section highlighted). */
function isNavActive(itemTo: string, pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (itemTo === '/') return path === '/'
  return path === itemTo || path.startsWith(`${itemTo}/`)
}

/**
 * Sidebar content: branding + grouped navigation. Rendered inside the
 * desktop aside and inside the mobile Sheet — `collapsed` only applies to
 * the desktop rail.
 *
 * Active state is computed from the location (not NavLink's className
 * callback) because Radix Slot — used by the collapsed-mode TooltipTrigger —
 * stringifies function classNames.
 */
export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const { pathname } = useLocation()
  const { user } = useAuth()
  // Role-filtered groups: only modules with verified backend access for the
  // signed-in role. Presentation only — the backend still enforces access.
  const groups = navGroupsForRole(user?.role)

  return (
    <div className="flex h-full flex-col">
      {/* Branding */}
      <div
        className={cn(
          'flex h-14 shrink-0 items-center gap-3 border-b border-sidebar-border px-4',
          collapsed && 'justify-center px-2',
        )}
      >
        <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
          <Activity aria-hidden className="size-4" />
        </div>
        {!collapsed && (
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-sm font-semibold text-sidebar-foreground">
              Hospital Workflow
            </span>
            <span className="truncate text-metadata text-sidebar-foreground/60">
              Management System
            </span>
          </div>
        )}
        {collapsed && (
          <span className="sr-only">
            Hospital Workflow Management System
          </span>
        )}
      </div>

      {/* Navigation groups */}
      <TooltipProvider>
        <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-4">
          <div className="flex flex-col gap-5">
            {groups.map((group) => (
              <div key={group.label} className="flex flex-col gap-1">
                {!collapsed && (
                  <p className="px-3 pb-1 text-metadata font-medium uppercase tracking-wide text-sidebar-foreground/50">
                    {group.label}
                  </p>
                )}
                {collapsed && (
                  <div className="mx-3 mb-1 border-t border-sidebar-border" />
                )}
                {group.items.map((item) => {
                  const active = isNavActive(item.to, pathname)
                  const link = (
                    <Link
                      to={item.to}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={navLinkClass(active, collapsed)}
                    >
                      <item.icon aria-hidden className="size-4 shrink-0" />
                      {!collapsed && (
                        <span className="truncate">{item.label}</span>
                      )}
                      {collapsed && <span className="sr-only">{item.label}</span>}
                    </Link>
                  )

                  return collapsed ? (
                    <Tooltip key={item.to}>
                      <TooltipTrigger asChild>{link}</TooltipTrigger>
                      <TooltipContent side="right">
                        {item.label}
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    <div key={item.to}>{link}</div>
                  )
                })}
              </div>
            ))}
          </div>
        </nav>
      </TooltipProvider>
    </div>
  )
}
