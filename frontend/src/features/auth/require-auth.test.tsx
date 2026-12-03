import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { RequireAuth } from './require-auth'
import { useAuth } from './use-auth'
import type { AuthContextValue } from './auth-context'

vi.mock('@/features/auth/use-auth')

const mockedUseAuth = vi.mocked(useAuth)

function authValue(overrides: Partial<AuthContextValue>): AuthContextValue {
  return {
    user: null,
    isAuthenticated: false,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    expireSession: vi.fn(),
    ...overrides,
  }
}

function LoginProbe() {
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from
  return <output>login-page{from ? `|from:${from}` : ''}</output>
}

function renderGuard(initialPath = '/patients') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route element={<RequireAuth />}>
          <Route path="/patients" element={<div>protected-content</div>} />
          <Route path="/dashboard" element={<div>dash-content</div>} />
        </Route>
        <Route path="/login" element={<LoginProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('RequireAuth', () => {
  it('shows a loading state while the session initializes', () => {
    mockedUseAuth.mockReturnValue(authValue({ isLoading: true }))
    renderGuard('/patients')

    expect(screen.getByRole('status')).toHaveTextContent(
      'Restoring session',
    )
    expect(screen.queryByText('protected-content')).not.toBeInTheDocument()
  })

  it('redirects unauthenticated users to /login preserving the destination', () => {
    mockedUseAuth.mockReturnValue(authValue({ isAuthenticated: false }))
    renderGuard('/patients')

    expect(screen.getByText('login-page|from:/patients')).toBeInTheDocument()
    expect(screen.queryByText('protected-content')).not.toBeInTheDocument()
  })

  it('renders the protected outlet when authenticated', () => {
    mockedUseAuth.mockReturnValue(
      authValue({
        isAuthenticated: true,
        user: {
          id: 1,
          username: 'u',
          full_name: 'User',
          role: 'Admin',
          department_id: null,
        },
      }),
    )
    renderGuard('/patients')

    expect(screen.getByText('protected-content')).toBeInTheDocument()
  })

  it('does not redirect loops: /login itself is outside the guard', () => {
    mockedUseAuth.mockReturnValue(authValue({ isAuthenticated: false }))
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route path="/patients" element={<div>protected</div>} />
          </Route>
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.getByText('login-page')).toBeInTheDocument()
  })
})
