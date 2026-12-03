import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { RequireModuleAccess } from './require-module-access'
import { useAuth } from './use-auth'
import type { AuthContextValue } from './auth-context'
import type { UserPublic } from './auth-service'

vi.mock('@/features/auth/use-auth', () => ({ useAuth: vi.fn() }))
const mockedUseAuth = vi.mocked(useAuth)

function userWith(role: string): UserPublic {
  return { id: 1, username: 'u', full_name: 'Test User', role, department_id: null }
}

function authValue(user: UserPublic | null): AuthContextValue {
  return {
    user,
    isAuthenticated: user !== null,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    expireSession: vi.fn(),
  }
}

function renderGate(role: string | null, roles: Parameters<typeof RequireModuleAccess>[0]['roles']) {
  mockedUseAuth.mockReturnValue(authValue(role ? userWith(role) : null))
  return render(
    <MemoryRouter initialEntries={['/patients']}>
      <Routes>
        <Route
          path="/patients"
          element={
            <RequireModuleAccess roles={roles}>
              <div>module-content</div>
            </RequireModuleAccess>
          }
        />
        <Route path="/visits" element={<div>visits-content</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => vi.clearAllMocks())

describe('RequireModuleAccess', () => {
  it('renders children for an allowed role', () => {
    renderGate('Doctor', ['Admin', 'Receptionist', 'Doctor'])
    expect(screen.getByText('module-content')).toBeInTheDocument()
  })

  it('shows AccessDeniedPage for a disallowed role', () => {
    renderGate('Pharmacy Assistant', ['Admin', 'Receptionist', 'Doctor'])
    expect(screen.getByText('Access denied')).toBeInTheDocument()
    expect(screen.queryByText('module-content')).not.toBeInTheDocument()
  })

  it('stays auth-only when the allowlist is empty', () => {
    renderGate('Lab Assistant', [])
    expect(screen.getByText('module-content')).toBeInTheDocument()
  })

  it('passes through when there is no user (guard handles auth upstream)', () => {
    renderGate(null, ['Admin'])
    expect(screen.getByText('module-content')).toBeInTheDocument()
  })

  it('links back to a role-appropriate home', async () => {
    const user = userEvent.setup()
    renderGate('Printing Assistant', ['Admin', 'Doctor'])

    // Printing Assistant's first visible module is /visits.
    const link = screen.getByRole('link', { name: /back to dashboard/i })
    expect(link).toHaveAttribute('href', '/visits')
    await user.click(link)
    expect(await screen.findByText('visits-content')).toBeInTheDocument()
  })
})
