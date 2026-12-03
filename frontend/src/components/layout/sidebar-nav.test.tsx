import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'
import { SidebarNav } from './sidebar-nav'
import { useAuth } from '@/features/auth/use-auth'
import type { UserPublic } from '@/features/auth/auth-service'

vi.mock('@/features/auth/use-auth', () => ({ useAuth: vi.fn() }))

const mockedUseAuth = vi.mocked(useAuth)

function mockUser(role: string | null) {
  mockedUseAuth.mockReturnValue({
    user: role
      ? ({
          id: 1,
          username: 'u',
          full_name: 'Test User',
          role,
          department_id: null,
        } satisfies UserPublic)
      : null,
    isAuthenticated: role !== null,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    expireSession: vi.fn(),
  })
}

function renderNav(ui: Parameters<typeof render>[0], route = '/') {
  return render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </TooltipProvider>,
  )
}

describe('SidebarNav', () => {
  beforeEach(() => mockUser('Admin'))

  it('renders branding and all navigation groups', () => {
    renderNav(<SidebarNav />)

    expect(screen.getByText('Hospital Workflow')).toBeInTheDocument()
    expect(screen.getByText('Management System')).toBeInTheDocument()
    for (const group of ['Overview', 'Patient Services', 'Clinical', 'Administration']) {
      expect(screen.getByText(group)).toBeInTheDocument()
    }
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Pharmacy' })).toHaveAttribute('href', '/pharmacy')
  })

  it('marks the active route', () => {
    renderNav(<SidebarNav />, '/patients')

    const active = screen.getByRole('link', { name: 'Patients' })
    expect(active).toHaveAttribute('aria-current', 'page')
    expect(active.className).toContain('bg-sidebar-accent')
  })

  it('hides labels and shows icon-only items when collapsed', () => {
    renderNav(<SidebarNav collapsed />)

    // Group labels are hidden; item labels remain for screen readers.
    expect(screen.queryByText('Patient Services')).not.toBeInTheDocument()
    expect(screen.queryByText('Hospital Workflow')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Patients' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Patients' }).className).toContain(
      'justify-center',
    )
  })

  it('calls onNavigate when a link is clicked (mobile drawer close)', async () => {
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    renderNav(<SidebarNav onNavigate={onNavigate} />, '/patients')

    await user.click(screen.getByRole('link', { name: 'Billing' }))
    expect(onNavigate).toHaveBeenCalledTimes(1)
  })

  it('shows only modules the role can access (Doctor)', () => {
    mockUser('Doctor')
    renderNav(<SidebarNav />)

    expect(screen.getByRole('link', { name: 'Dashboard' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Patients' })).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Doctor Queue' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Consultations' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Laboratory' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Pharmacy' })).toBeInTheDocument()
    // No verified access:
    expect(screen.queryByRole('link', { name: 'Billing' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Reports' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
  })

  it('shows only Visits for Printing Assistant (no dashboard endpoint)', () => {
    mockUser('Printing Assistant')
    renderNav(<SidebarNav />)

    expect(screen.getByRole('link', { name: 'Visits' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Patients' })).not.toBeInTheDocument()
    expect(screen.queryByText('Overview')).not.toBeInTheDocument()
    expect(screen.queryByText('Clinical')).not.toBeInTheDocument()
    expect(screen.queryByText('Administration')).not.toBeInTheDocument()
  })

  it('renders no module links when there is no authenticated user', () => {
    mockUser(null)
    renderNav(<SidebarNav />)

    expect(screen.queryByRole('link', { name: 'Patients' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Visits' })).not.toBeInTheDocument()
  })
})
