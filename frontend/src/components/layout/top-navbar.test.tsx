import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TopNavbar } from './top-navbar'
import { useAuth } from '@/features/auth/use-auth'

vi.mock('@/features/auth/use-auth', () => ({ useAuth: vi.fn() }))

const mockedUseAuth = vi.mocked(useAuth)
const mockedLogout = vi.fn()

function renderNavbar(props?: Partial<Parameters<typeof TopNavbar>[0]>) {
  return render(
    <MemoryRouter initialEntries={['/patients']}>
      <TopNavbar
        collapsed={false}
        onToggleSidebar={() => {}}
        onMenuClick={() => {}}
        {...props}
      />
    </MemoryRouter>,
  )
}

describe('TopNavbar', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.classList.remove('dark')
    mockedLogout.mockReset()
    mockedUseAuth.mockReturnValue({
      user: {
        id: 1,
        username: 'admin',
        full_name: 'Hospital Administrator',
        role: 'Admin',
        department_id: null,
      },
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      logout: mockedLogout,
      expireSession: vi.fn(),
    })
  })

  it('renders navigation controls and breadcrumbs for the current route', () => {
    renderNavbar()

    expect(
      screen.getByRole('button', { name: 'Open navigation menu' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Collapse sidebar' }),
    ).toBeInTheDocument()
    // Breadcrumb shows the nav-config hierarchy, not the raw path.
    expect(screen.getByText('Patient Services')).toBeInTheDocument()
    expect(screen.getByText('Patients')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument()
  })

  it('toggles the theme via the shared theme state', async () => {
    const user = userEvent.setup()
    renderNavbar()

    // Starts in light mode (jsdom: no stored pref, no dark media query).
    const toggle = screen.getByRole('button', { name: 'Switch to dark theme' })
    await user.click(toggle)
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(window.localStorage.getItem('hwms-theme')).toBe('dark')
  })

  it('shows the signed-in user and working logout in the user menu', async () => {
    const user = userEvent.setup()
    renderNavbar()

    await user.click(screen.getByRole('button', { name: 'User menu' }))
    const menu = screen.getByRole('menu')
    expect(within(menu).getByText('Hospital Administrator')).toBeInTheDocument()
    expect(within(menu).getByText('Admin')).toBeInTheDocument()
    expect(
      within(menu).getByRole('menuitem', { name: 'Profile' }),
    ).toBeInTheDocument()

    await user.click(within(menu).getByRole('menuitem', { name: 'Log out' }))
    expect(mockedLogout).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['multi-word name', 'Hospital Administrator', 'HA'],
    ['single-word name', 'Cher', 'C'],
    ['name with extra spaces', '  Jane   Doe  ', 'JD'],
  ])('derives avatar initials from %s', (_label, fullName, expected) => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: 1,
        username: 'u',
        full_name: fullName,
        role: 'Admin',
        department_id: null,
      },
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      logout: mockedLogout,
      expireSession: vi.fn(),
    })
    renderNavbar()

    const trigger = screen.getByRole('button', { name: 'User menu' })
    expect(trigger).toHaveTextContent(expected)
  })

  it('falls back gracefully when the user has no name', () => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: 1,
        username: 'u',
        full_name: '',
        role: 'Admin',
        department_id: null,
      },
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      logout: mockedLogout,
      expireSession: vi.fn(),
    })
    renderNavbar()

    expect(screen.getByRole('button', { name: 'User menu' })).toHaveTextContent(
      'Signed in',
    )
  })

  it('invokes sidebar callbacks', async () => {
    const user = userEvent.setup()
    let menuClicks = 0
    let toggles = 0
    renderNavbar({
      onMenuClick: () => menuClicks++,
      onToggleSidebar: () => toggles++,
    })

    await user.click(screen.getByRole('button', { name: 'Open navigation menu' }))
    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    expect(menuClicks).toBe(1)
    expect(toggles).toBe(1)
  })
})
