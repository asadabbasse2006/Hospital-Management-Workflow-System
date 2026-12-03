import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { RootLayout } from './root-layout'
import { useAuth } from '@/features/auth/use-auth'

vi.mock('@/features/auth/use-auth', () => ({ useAuth: vi.fn() }))

const mockedUseAuth = vi.mocked(useAuth)

beforeEach(() => {
  mockedUseAuth.mockReturnValue({
    user: {
      id: 1,
      username: 'admin',
      full_name: 'Test Admin',
      role: 'Admin',
      department_id: null,
    },
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    expireSession: vi.fn(),
  })
})

function renderShell(initialPath = '/') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route element={<RootLayout />}>
          <Route path="/" element={<div>Dashboard content</div>} />
          <Route path="/patients" element={<div>Patients content</div>} />
          <Route path="*" element={<div>Not found content</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('RootLayout app shell', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.classList.remove('dark')
  })

  it('renders sidebar navigation, top navbar, and the routed page', () => {
    renderShell('/')

    expect(screen.getByText('Hospital Workflow')).toBeInTheDocument()
    expect(screen.getByText('Dashboard content')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'User menu' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('navigation', { name: 'Primary' }),
    ).toBeInTheDocument()
  })

  it('collapses and expands the desktop sidebar via the navbar toggle', async () => {
    const user = userEvent.setup()
    renderShell('/')

    // Expanded: group labels and full branding visible.
    expect(screen.getByText('Patient Services')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    expect(screen.queryByText('Patient Services')).not.toBeInTheDocument()
    expect(screen.queryByText('Hospital Workflow')).not.toBeInTheDocument()
    // Nav links remain accessible (icon + sr-only label).
    expect(screen.getByRole('link', { name: 'Patients' })).toBeInTheDocument()
    expect(window.localStorage.getItem('hwms-sidebar-collapsed')).toBe('1')

    await user.click(screen.getByRole('button', { name: 'Expand sidebar' }))
    expect(screen.getByText('Patient Services')).toBeInTheDocument()
  })

  it('opens the mobile navigation sheet and closes it after selecting a route', async () => {
    const user = userEvent.setup()
    renderShell('/')

    await user.click(screen.getByRole('button', { name: 'Open navigation menu' }))

    // Sheet is open: a second copy of the nav exists (desktop aside + sheet).
    const dialogs = screen.getAllByRole('dialog')
    expect(dialogs.length).toBeGreaterThan(0)

    const sheet = dialogs[dialogs.length - 1]
    await user.click(within(sheet).getByRole('link', { name: 'Patients' }))

    // Navigation happened and the sheet closed (Radix exit animation).
    expect(await screen.findByText('Patients content')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryAllByRole('dialog')).toHaveLength(0)
    })
  })

  it('keeps working on unknown routes', () => {
    renderShell('/totally/unknown')
    expect(screen.getByText('Not found content')).toBeInTheDocument()
  })

  it('provides a skip-to-content link targeting the main landmark', async () => {
    const user = userEvent.setup()
    renderShell('/')

    const skip = screen.getByRole('link', { name: 'Skip to content' })
    expect(skip).toHaveAttribute('href', '#main-content')

    // It is the first tab stop and moves focus to main content.
    await user.tab()
    expect(skip).toHaveFocus()
    const main = document.getElementById('main-content')
    expect(main).not.toBeNull()
    expect(main?.tagName).toBe('MAIN')
  })

  it('closes the mobile sheet with the Escape key', async () => {
    const user = userEvent.setup()
    renderShell('/')

    await user.click(screen.getByRole('button', { name: 'Open navigation menu' }))
    expect(screen.getAllByRole('dialog').length).toBeGreaterThan(0)

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryAllByRole('dialog')).toHaveLength(0)
    })
  })

  it('exposes sidebar links as keyboard-focusable navigation', () => {
    renderShell('/')

    const nav = screen.getByRole('navigation', { name: 'Primary' })
    const links = within(nav).getAllByRole('link')
    // Admin sees 9 verified modules (Reports/Settings have no backend;
    // Doctor Queue/Consultations are Doctor-only).
    expect(links).toHaveLength(9)
    // Every nav entry is a real anchor — keyboard/screen-reader operable.
    links.forEach((link) => {
      expect(link).toHaveAttribute('href')
      link.focus()
      expect(link).toHaveFocus()
    })
  })
})
