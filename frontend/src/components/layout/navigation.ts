import type { BreadcrumbCrumb } from '@/components/common/breadcrumb-trail'
import {
  Building2,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  CreditCard,
  FlaskConical,
  LayoutDashboard,
  MessageSquare,
  Pill,
  Settings,
  Stethoscope,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react'

/**
 * Exact role strings enforced by the backend
 * (app/modules/auth/dependencies.py::ALL_ROLES). Capitalization and
 * spacing must match verbatim — the backend compares literally.
 */
export const BACKEND_ROLES = [
  'Admin',
  'Receptionist',
  'Doctor',
  'Lab Assistant',
  'Pathologist',
  'Pharmacy Assistant',
  'Printing Assistant',
] as const

export type BackendRole = (typeof BACKEND_ROLES)[number]

/**
 * Centralized, typed navigation configuration.
 *
 * This is the single source of truth for the sidebar, breadcrumbs, module
 * route guards, and placeholder routes. `roles` is the verified allowlist
 * from docs/authentication-integration-contract.md §5 — an entry is shown
 * only to roles with verified backend access. An empty `roles` array means
 * NO verified backend module exists (Reports/Settings are frontend
 * placeholders): the item is hidden from every role's navigation and its
 * route stays protected by authentication only.
 *
 * These checks are presentation-only. Hidden navigation is not
 * authorization — the backend enforces real permissions per request.
 */
export interface NavItem {
  label: string
  /** Absolute app path, e.g. '/patients'. */
  to: string
  icon: LucideIcon
  /** Verified roles allowed to see/use this module. [] = no verified access. */
  roles: BackendRole[]
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

const ALL_BUT_PRINTING: BackendRole[] = BACKEND_ROLES.filter(
  (r) => r !== 'Printing Assistant',
)

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    // Printing Assistant has no /dashboard/* endpoint (contract §5).
    items: [{ label: 'Dashboard', to: '/', icon: LayoutDashboard, roles: ALL_BUT_PRINTING }],
  },
  {
    label: 'Patient Services',
    items: [
      // Patients: Admin/Receptionist full, Doctor own-patients search.
      { label: 'Patients', to: '/patients', icon: Users, roles: ['Admin', 'Receptionist', 'Doctor'] },
      // Appointments: Admin/Receptionist/Doctor.
      { label: 'Appointments', to: '/appointments', icon: CalendarDays, roles: ['Admin', 'Receptionist', 'Doctor'] },
      // Visits queue: any authenticated role (service-level scoping).
      { label: 'Visits', to: '/visits', icon: ClipboardList, roles: [...BACKEND_ROLES] },
      // Doctor Queue: Doctor only (require_roles("Doctor")).
      { label: 'Doctor Queue', to: '/doctor-queue', icon: Stethoscope, roles: ['Doctor'] },
    ],
  },
  {
    label: 'Clinical',
    items: [
      // Consultations: Doctor only.
      { label: 'Consultations', to: '/consultations', icon: MessageSquare, roles: ['Doctor'] },
      // Laboratory: Admin catalog mgmt, Doctor order ops, Lab Assistant
      // specimen/results, Pathologist review/finalize.
      { label: 'Laboratory', to: '/laboratory', icon: FlaskConical, roles: ['Admin', 'Doctor', 'Lab Assistant', 'Pathologist'] },
      // Pharmacy: Admin + Pharmacy Assistant ops, Doctor prescriptions.
      { label: 'Pharmacy', to: '/pharmacy', icon: Pill, roles: ['Admin', 'Doctor', 'Pharmacy Assistant'] },
    ],
  },
  {
    label: 'Administration',
    items: [
      // Billing: Admin + Receptionist.
      { label: 'Billing', to: '/billing', icon: CreditCard, roles: ['Admin', 'Receptionist'] },
      // Users/Departments management: Admin only.
      { label: 'Users', to: '/users', icon: UserCog, roles: ['Admin'] },
      { label: 'Departments', to: '/departments', icon: Building2, roles: ['Admin'] },
      // No verified backend module — hidden from all roles; routes remain
      // auth-only placeholders (ambiguous → authentication only).
      { label: 'Reports', to: '/reports', icon: ChartColumn, roles: [] },
      { label: 'Settings', to: '/settings', icon: Settings, roles: [] },
    ],
  },
]

/** Human-readable titles for registered routes that are not nav items. */
export const ROUTE_TITLES: Record<string, string> = {
  '/design-system': 'Design System',
}

export type { BreadcrumbCrumb }

/** All module paths (nav items except the index route). */
export const MODULE_PATHS = NAV_GROUPS.flatMap((group) =>
  group.items.map((item) => item.to),
)

/**
 * Returns the navigation groups visible to a role: items filtered by their
 * verified `roles` allowlist, empty groups dropped. Unknown/null roles see
 * nothing — fail closed for presentation.
 */
export function navGroupsForRole(
  role: string | null | undefined,
): NavGroup[] {
  if (!role) return []
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      (item.roles as readonly string[]).includes(role),
    ),
  })).filter((group) => group.items.length > 0)
}

/**
 * Returns the verified role allowlist for a module path, or null when the
 * path is not a role-gated module (index-adjacent pages, design-system,
 * items with no verified access). Used by the route-level access gate.
 */
export function rolesForPath(path: string): BackendRole[] | null {
  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path
  for (const group of NAV_GROUPS) {
    const item = group.items.find((entry) => entry.to === normalized)
    if (item) {
      return item.roles.length > 0 ? item.roles : null
    }
  }
  return null
}

/** First navigable path for a role — used by AccessDeniedPage's safe link. */
export function homePathForRole(role: string | null | undefined): string {
  return navGroupsForRole(role)[0]?.items[0]?.to ?? '/'
}

/**
 * Derives breadcrumb crumbs for a pathname using the navigation config.
 * Matched module routes produce [group, page]; other known routes produce a
 * single title crumb; anything else falls back to a "Not Found" crumb.
 */
export function breadcrumbsForPath(pathname: string): BreadcrumbCrumb[] {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname

  for (const group of NAV_GROUPS) {
    const item = group.items.find((entry) => entry.to === path)
    if (item) {
      return path === '/' ? [{ label: item.label }] : [
        { label: group.label },
        { label: item.label },
      ]
    }
  }

  const title = ROUTE_TITLES[path]
  if (title) return [{ label: title }]

  return [{ label: 'Not Found' }]
}
