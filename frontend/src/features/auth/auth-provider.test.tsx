import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/services/api-client'
import { AuthProvider } from './auth-provider'
import { useAuth } from './use-auth'
import { fetchMe, login, logout } from './auth-service'
import type { UserPublic } from './auth-service'

vi.mock('@/features/auth/auth-service', () => ({
  fetchMe: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}))

const mockedFetchMe = vi.mocked(fetchMe)
const mockedLogin = vi.mocked(login)
const mockedLogout = vi.mocked(logout)

const USER: UserPublic = {
  id: 3,
  username: 'dr.sara',
  full_name: 'Dr. Sara Khan',
  role: 'Doctor',
  department_id: 1,
}

/** Renders auth state plus buttons that invoke each context action. */
function Harness() {
  const { user, isAuthenticated, isLoading, login, logout, expireSession } =
    useAuth()
  return (
    <div>
      <output>
        {isLoading
          ? 'loading'
          : isAuthenticated
            ? `authed:${user?.full_name}`
            : 'anonymous'}
      </output>
      <button
        type="button"
        onClick={() => void login('dr.sara', 'pw').catch(() => {})}
      >
        do-login
      </button>
      <button
        type="button"
        onClick={() => void logout().catch(() => {})}
      >
        do-logout
      </button>
      <button type="button" onClick={expireSession}>
        do-expire
      </button>
    </div>
  )
}

function renderWithAuth(children: ReactNode = <Harness />, strict = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const tree = (
    <QueryClientProvider client={client}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  )
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('AuthProvider session bootstrap', () => {
  it('restores the session via /auth/me on mount', async () => {
    mockedFetchMe.mockResolvedValue(USER)
    renderWithAuth()

    expect(await screen.findByText('authed:Dr. Sara Khan')).toBeInTheDocument()
    expect(mockedFetchMe).toHaveBeenCalledTimes(1)
  })

  it('treats ApiError(401) as unauthenticated, not a crash', async () => {
    mockedFetchMe.mockRejectedValue(
      new ApiError(401, 'Session is invalid or expired.'),
    )
    renderWithAuth()

    expect(await screen.findByText('anonymous')).toBeInTheDocument()
  })

  it('shows loading while the session check is in flight', () => {
    mockedFetchMe.mockReturnValue(new Promise(() => {}))
    renderWithAuth()

    expect(screen.getByText('loading')).toBeInTheDocument()
  })

  it('dedupes the bootstrap request under React StrictMode', async () => {
    mockedFetchMe.mockResolvedValue(USER)
    renderWithAuth(<Harness />, true)

    expect(await screen.findByText('authed:Dr. Sara Khan')).toBeInTheDocument()
    expect(mockedFetchMe).toHaveBeenCalledTimes(1)
  })
})

describe('AuthProvider login', () => {
  it('authenticates the user on success without refetching /auth/me', async () => {
    const user = userEvent.setup()
    mockedFetchMe.mockRejectedValue(new ApiError(401, 'no session'))
    mockedLogin.mockResolvedValue(USER)
    renderWithAuth()

    expect(await screen.findByText('anonymous')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'do-login' }))

    expect(await screen.findByText('authed:Dr. Sara Khan')).toBeInTheDocument()
    expect(mockedLogin).toHaveBeenCalledWith('dr.sara', 'pw')
    expect(mockedFetchMe).toHaveBeenCalledTimes(1)
  })

  it('stays anonymous and propagates ApiError on bad credentials', async () => {
    const user = userEvent.setup()
    mockedFetchMe.mockRejectedValue(new ApiError(401, 'no session'))
    mockedLogin.mockRejectedValue(
      new ApiError(401, 'Invalid username or password.'),
    )
    renderWithAuth()

    expect(await screen.findByText('anonymous')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'do-login' }))

    await waitFor(() => expect(mockedLogin).toHaveBeenCalled())
    expect(screen.getByText('anonymous')).toBeInTheDocument()
  })
})

describe('AuthProvider logout', () => {
  it('clears auth state after a successful logout', async () => {
    const user = userEvent.setup()
    mockedFetchMe.mockResolvedValue(USER)
    mockedLogout.mockResolvedValue(undefined)
    renderWithAuth()

    expect(await screen.findByText('authed:Dr. Sara Khan')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'do-logout' }))

    expect(await screen.findByText('anonymous')).toBeInTheDocument()
    expect(mockedLogout).toHaveBeenCalledTimes(1)
  })

  it('treats ApiError(401) as an already-dead session and clears state', async () => {
    const user = userEvent.setup()
    mockedFetchMe.mockResolvedValue(USER)
    mockedLogout.mockRejectedValue(
      new ApiError(401, 'Session is invalid or expired.'),
    )
    renderWithAuth()

    expect(await screen.findByText('authed:Dr. Sara Khan')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'do-logout' }))

    expect(await screen.findByText('anonymous')).toBeInTheDocument()
  })

  it('keeps auth state when logout fails unexpectedly', async () => {
    const user = userEvent.setup()
    mockedFetchMe.mockResolvedValue(USER)
    mockedLogout.mockRejectedValue(new ApiError(500, 'Request failed (500).'))
    renderWithAuth()

    expect(await screen.findByText('authed:Dr. Sara Khan')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'do-logout' }))

    await waitFor(() => expect(mockedLogout).toHaveBeenCalled())
    expect(screen.getByText('authed:Dr. Sara Khan')).toBeInTheDocument()
  })
})

describe('AuthProvider expireSession', () => {
  it('clears auth state locally without calling the API', async () => {
    const user = userEvent.setup()
    mockedFetchMe.mockResolvedValue(USER)
    renderWithAuth()

    expect(await screen.findByText('authed:Dr. Sara Khan')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'do-expire' }))

    expect(await screen.findByText('anonymous')).toBeInTheDocument()
    expect(mockedLogout).not.toHaveBeenCalled()
    expect(mockedFetchMe).toHaveBeenCalledTimes(1)
  })
})
