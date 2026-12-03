import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/services/api-client'
import { AuthProvider } from './auth-provider'
import { LoginPage } from './login-page'
import { fetchMe, login } from './auth-service'
import type { UserPublic } from './auth-service'

vi.mock('@/features/auth/auth-service', () => ({
  fetchMe: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}))

const mockedFetchMe = vi.mocked(fetchMe)
const mockedLogin = vi.mocked(login)

const USER: UserPublic = {
  id: 5,
  username: 'reception.omar',
  full_name: 'Omar Raza',
  role: 'Receptionist',
  department_id: null,
}

function LocationProbe() {
  const location = useLocation()
  return (
    <output>
      {location.pathname}
      {location.state && typeof location.state === 'object' && 'from' in location.state
        ? `|from:${String((location.state as { from?: unknown }).from)}`
        : ''}
    </output>
  )
}

function renderLogin(initialEntry: string | { pathname: string; state?: unknown } = '/login') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<LocationProbe />} />
            <Route path="/patients" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  )
}

async function fillAndSubmit(username: string, password: string) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText(/username/i), username)
  await user.type(screen.getByLabelText(/password/i), password)
  await user.click(screen.getByRole('button', { name: /sign in/i }))
  return user
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedFetchMe.mockRejectedValue(new ApiError(401, 'no session'))
})

describe('LoginPage', () => {
  it('renders username and password fields with accessible labels', async () => {
    renderLogin()

    expect(await screen.findByLabelText(/username/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/password/i)).toHaveAttribute(
      'type',
      'password',
    )
    expect(
      screen.getByRole('button', { name: 'Sign in' }),
    ).toBeInTheDocument()
  })

  it('requires both fields before submitting', async () => {
    const user = userEvent.setup()
    renderLogin()
    await screen.findByLabelText(/username/i)

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter your username.',
    )
    expect(mockedLogin).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText(/username/i), 'ab')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(mockedLogin).not.toHaveBeenCalled()
  })

  it('logs in and navigates to the dashboard by default', async () => {
    mockedLogin.mockResolvedValue(USER)
    renderLogin()
    await screen.findByLabelText(/username/i)

    await fillAndSubmit('reception.omar', 'correct-horse')

    // After login the '/' probe renders — navigation succeeded.
    expect(await screen.findByText('/')).toBeInTheDocument()
    expect(mockedLogin).toHaveBeenCalledWith('reception.omar', 'correct-horse')
  })

  it('returns to the preserved destination after login', async () => {
    mockedLogin.mockResolvedValue(USER)
    renderLogin({ pathname: '/login', state: { from: '/patients' } })
    await screen.findByLabelText(/username/i)

    await fillAndSubmit('reception.omar', 'correct-horse')

    expect(await screen.findByText('/patients')).toBeInTheDocument()
  })

  it('ignores unsafe redirect targets', async () => {
    mockedLogin.mockResolvedValue(USER)
    renderLogin({ pathname: '/login', state: { from: 'https://evil.example' } })
    await screen.findByLabelText(/username/i)

    await fillAndSubmit('reception.omar', 'correct-horse')

    expect(await screen.findByText('/')).toBeInTheDocument()
  })

  it('shows a safe error for invalid credentials', async () => {
    mockedLogin.mockRejectedValue(
      new ApiError(401, 'Invalid username or password.'),
    )
    renderLogin()
    await screen.findByLabelText(/username/i)

    await fillAndSubmit('reception.omar', 'wrong')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invalid username or password.',
    )
    // Still on the login page.
    expect(screen.getByLabelText(/username/i)).toBeInTheDocument()
  })

  it('shows a friendly message when the server is unreachable', async () => {
    mockedLogin.mockRejectedValue(new ApiError(0, 'Request failed (0).'))
    renderLogin()
    await screen.findByLabelText(/username/i)

    await fillAndSubmit('reception.omar', 'pw')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to reach the server',
    )
  })

  it('prevents duplicate submissions while pending', async () => {
    let resolveLogin: (u: UserPublic) => void = () => {}
    mockedLogin.mockImplementation(
      () =>
        new Promise<UserPublic>((resolve) => {
          resolveLogin = resolve
        }),
    )
    const user = userEvent.setup()
    renderLogin()
    await screen.findByLabelText(/username/i)

    await user.type(screen.getByLabelText(/username/i), 'reception.omar')
    await user.type(screen.getByLabelText(/password/i), 'pw')

    const submit = screen.getByRole('button', { name: /sign in/i })
    await user.click(submit)
    await user.click(submit)

    expect(mockedLogin).toHaveBeenCalledTimes(1)

    resolveLogin(USER)
    await waitFor(() =>
      expect(screen.queryByLabelText(/username/i)).not.toBeInTheDocument(),
    )
  })

  it('redirects away when a session already exists', async () => {
    mockedFetchMe.mockResolvedValue(USER)
    renderLogin()

    // LoginPage sees isAuthenticated → navigates to '/' probe.
    expect(await screen.findByText('/')).toBeInTheDocument()
  })
})
