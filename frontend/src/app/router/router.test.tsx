import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/services/api-client'
import { AppProviders } from '@/app/providers/app-providers'
import { queryClient } from '@/app/providers/query-client'
import { fetchMe } from '@/features/auth/auth-service'
import type { UserPublic } from '@/features/auth/auth-service'
import { routes } from './index'

vi.mock('@/features/auth/auth-service', () => ({
  fetchMe: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}))

const mockedFetchMe = vi.mocked(fetchMe)

const TEST_USER: UserPublic = {
  id: 1,
  username: 'admin',
  full_name: 'Test Admin',
  role: 'Admin',
  department_id: null,
}

/**
 * Router tests render the real route table through a memory router inside
 * the real provider composition. The auth service is mocked so the session
 * bootstrap resolves deterministically.
 */

function renderAt(path: string) {
  const memoryRouter = createMemoryRouter(routes, {
    initialEntries: [path],
  })
  return render(
    <AppProviders>
      <RouterProvider router={memoryRouter} />
    </AppProviders>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  queryClient.clear()
  mockedFetchMe.mockResolvedValue(TEST_USER)
})

describe('application router', () => {
  it('renders the dashboard placeholder on the root route', async () => {
    renderAt('/')

    expect(
      await screen.findByRole('heading', { name: 'Dashboard' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Dashboard coming soon')).toBeInTheDocument()
  })

  it('renders the design-system preview inside the shell', async () => {
    renderAt('/design-system')

    expect(
      await screen.findByRole('heading', { name: 'Design System' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Color palette')).toBeInTheDocument()
  })

  it('renders the patient directory on /patients', async () => {
    renderAt('/patients')

    expect(
      await screen.findByRole('heading', { name: 'Patient Management' }),
    ).toBeInTheDocument()
    expect(
      screen.getByLabelText(/search patients/i),
    ).toBeInTheDocument()
    expect(screen.getByText('Search for a patient')).toBeInTheDocument()
  })

  it('renders the app shell (sidebar + navbar) around child routes', async () => {
    renderAt('/')

    // Sidebar branding and primary nav are part of the shell.
    expect(
      await screen.findByText('Hospital Workflow'),
    ).toBeInTheDocument()
    expect(
      (await screen.findAllByRole('link', { name: 'Patients' })).length,
    ).toBeGreaterThan(0)
    // Top navbar controls are present.
    expect(
      screen.getByRole('button', { name: 'User menu' }),
    ).toBeInTheDocument()
  })

  it('renders the Not Found page for unknown routes inside the shell', async () => {
    renderAt('/definitely/not/a/real/route')

    expect(await screen.findByText('Page not found')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Back to dashboard' }),
    ).toHaveAttribute('href', '/')
    // The shell still renders around the 404.
    expect(screen.getByText('Hospital Workflow')).toBeInTheDocument()
  })

  it('redirects unauthenticated users to /login', async () => {
    mockedFetchMe.mockRejectedValue(
      new ApiError(401, 'Session is invalid or expired.'),
    )
    renderAt('/patients')

    // The standalone login page renders — no app shell.
    expect(
      await screen.findByRole('button', { name: 'Sign in' }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/username/i)).toBeInTheDocument()
    expect(screen.queryByText('Hospital Workflow')).not.toBeInTheDocument()
  })

  it('keeps /login reachable without a session', async () => {
    mockedFetchMe.mockRejectedValue(
      new ApiError(401, 'Session is invalid or expired.'),
    )
    renderAt('/login')

    expect(
      await screen.findByRole('button', { name: 'Sign in' }),
    ).toBeInTheDocument()
  })
})
