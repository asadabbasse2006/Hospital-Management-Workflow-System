import { describe, expect, it } from 'vitest'

import {
  BACKEND_ROLES,
  breadcrumbsForPath,
  homePathForRole,
  MODULE_PATHS,
  NAV_GROUPS,
  navGroupsForRole,
  rolesForPath,
} from './navigation'

describe('NAV_GROUPS', () => {
  it('contains the expected groups and items', () => {
    expect(NAV_GROUPS.map((g) => g.label)).toEqual([
      'Overview',
      'Patient Services',
      'Clinical',
      'Administration',
    ])
    expect(MODULE_PATHS).toContain('/patients')
    expect(MODULE_PATHS).toContain('/settings')
    expect(MODULE_PATHS).toHaveLength(13)
  })

  it('uses unique paths', () => {
    expect(new Set(MODULE_PATHS).size).toBe(MODULE_PATHS.length)
  })
})

describe('breadcrumbsForPath', () => {
  it('returns a single crumb for the dashboard index', () => {
    expect(breadcrumbsForPath('/')).toEqual([{ label: 'Dashboard' }])
  })

  it('returns group + page crumbs for module routes', () => {
    expect(breadcrumbsForPath('/patients')).toEqual([
      { label: 'Patient Services' },
      { label: 'Patients' },
    ])
    expect(breadcrumbsForPath('/laboratory')).toEqual([
      { label: 'Clinical' },
      { label: 'Laboratory' },
    ])
  })

  it('returns a titled crumb for non-nav routes', () => {
    expect(breadcrumbsForPath('/design-system')).toEqual([
      { label: 'Design System' },
    ])
  })

  it('falls back to Not Found for unknown routes', () => {
    expect(breadcrumbsForPath('/no/such/page')).toEqual([
      { label: 'Not Found' },
    ])
  })

  it('normalizes trailing slashes', () => {
    expect(breadcrumbsForPath('/patients/')).toEqual([
      { label: 'Patient Services' },
      { label: 'Patients' },
    ])
  })
})

describe('role-based navigation', () => {
  const visiblePaths = (role: string) =>
    navGroupsForRole(role).flatMap((g) => g.items.map((i) => i.to))

  it('declares the seven exact backend role strings', () => {
    expect(BACKEND_ROLES).toEqual([
      'Admin',
      'Receptionist',
      'Doctor',
      'Lab Assistant',
      'Pathologist',
      'Pharmacy Assistant',
      'Printing Assistant',
    ])
  })

  it.each([
    ['Admin', ['/','/patients','/appointments','/visits','/laboratory','/pharmacy','/billing','/users','/departments']],
    ['Receptionist', ['/','/patients','/appointments','/visits','/billing']],
    ['Doctor', ['/','/patients','/appointments','/visits','/doctor-queue','/consultations','/laboratory','/pharmacy']],
    ['Lab Assistant', ['/','/visits','/laboratory']],
    ['Pathologist', ['/','/visits','/laboratory']],
    ['Pharmacy Assistant', ['/','/visits','/pharmacy']],
    ['Printing Assistant', ['/visits']],
  ])('%s sees exactly the verified modules', (role, expected) => {
    expect(visiblePaths(role).sort()).toEqual([...expected].sort())
  })

  it('hides Reports and Settings from every role (no verified backend)', () => {
    for (const role of BACKEND_ROLES) {
      expect(visiblePaths(role)).not.toContain('/reports')
      expect(visiblePaths(role)).not.toContain('/settings')
    }
  })

  it('returns no groups for unknown or missing roles', () => {
    expect(navGroupsForRole(null)).toEqual([])
    expect(navGroupsForRole('Superuser')).toEqual([])
    expect(navGroupsForRole(undefined)).toEqual([])
  })

  it('drops groups that become empty after filtering', () => {
    const groups = navGroupsForRole('Printing Assistant')
    expect(groups).toHaveLength(1)
    expect(groups[0].label).toBe('Patient Services')
  })

  it('rolesForPath returns the allowlist for gated modules', () => {
    expect(rolesForPath('/patients')).toEqual(['Admin', 'Receptionist', 'Doctor'])
    expect(rolesForPath('/doctor-queue')).toEqual(['Doctor'])
    expect(rolesForPath('/')).toContain('Admin')
    expect(rolesForPath('/')).not.toContain('Printing Assistant')
  })

  it('rolesForPath returns null for auth-only routes', () => {
    expect(rolesForPath('/reports')).toBeNull()
    expect(rolesForPath('/settings')).toBeNull()
    expect(rolesForPath('/design-system')).toBeNull()
    expect(rolesForPath('/nope')).toBeNull()
  })

  it('homePathForRole picks the first visible module', () => {
    expect(homePathForRole('Admin')).toBe('/')
    expect(homePathForRole('Printing Assistant')).toBe('/visits')
    expect(homePathForRole(null)).toBe('/')
  })
})
