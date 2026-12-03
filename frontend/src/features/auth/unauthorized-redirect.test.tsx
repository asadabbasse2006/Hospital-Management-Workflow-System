import { act, render, screen } from '@testing-library/react'
import {
  AxiosError,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppProviders } from '@/app/providers/app-providers'
import { RootLayout } from '@/app/layouts/root-layout'
import { apiClient } from '@/services/api-client'
import { fetchMe } from '@/features/auth/auth-service'
import type { UserPublic } from '@/features/auth/auth-service'

/**
 * Integration test for the 401 → session-expiry → /login flow, using the
 * REAL apiClient (fake adapter), REAL AuthProvider, and REAL RootLayout.
 * Only the auth service's HTTP functions are mocked.
 */

vi.mock('@/features/auth/auth-service', () => ({
  fetchMe: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}))

const mockedFetchMe = vi.mocked(fetchMe)

const USER: UserPublic = {
  id: 9,
  username: 'admin',
  full_name: 'Hospital Admin',
  role: 'Admin',
  department_id: null,
}

let responder: (config: InternalAxiosRequestConfig) => AxiosResponse

const fakeAdapter: AxiosAdapter = async (config) => {
  const response = await responder(config)
  const validate = config.validateStatus ?? ((s: number) => s >= 200 && s < 300)
  if (!validate(response.status)) {
    throw new AxiosError(
      `Request failed with status code ${response.status}`,
      AxiosError.ERR_BAD_RESPONSE,
      config,
      null,
      response,
    )
  }
  return response
}

const originalAdapter = apiClient.defaults.adapter

function respondWith(status: number, data: unknown = {}): AxiosResponse {
  return {
    data,
    status,
    statusText: '',
    headers: {},
    config: {} as InternalAxiosRequestConfig,
  }
}

function renderShell() {
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<RootLayout />}>
            <Route index element={<div>protected-home</div>} />
          </Route>
          <Route path="/login" element={<div>login-page</div>} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  )
}

beforeEach(() => {
  responder = () => respondWith(200, { ok: true })
  apiClient.defaults.adapter = fakeAdapter
  mockedFetchMe.mockResolvedValue(USER)
})

afterAll(() => {
  apiClient.defaults.adapter = originalAdapter
})

describe('401 session-expiry redirect', () => {
  it('clears auth state and navigates to /login on a protected 401', async () => {
    renderShell()
    expect(await screen.findByText('protected-home')).toBeInTheDocument()

    responder = () => respondWith(401, { detail: 'Session is invalid or expired.' })
    await act(async () => {
      await apiClient.get('/patients').catch(() => {})
    })

    expect(await screen.findByText('login-page')).toBeInTheDocument()
    expect(screen.queryByText('protected-home')).not.toBeInTheDocument()
  })

  it('does not loop when further 401s arrive after redirect', async () => {
    renderShell()
    expect(await screen.findByText('protected-home')).toBeInTheDocument()

    responder = () => respondWith(401, { detail: 'Session is invalid or expired.' })
    await act(async () => {
      await apiClient.get('/patients').catch(() => {})
      await apiClient.get('/visits').catch(() => {})
    })

    expect(await screen.findByText('login-page')).toBeInTheDocument()
  })

  it('does not redirect for auth-endpoint 401s', async () => {
    renderShell()
    expect(await screen.findByText('protected-home')).toBeInTheDocument()

    responder = () => respondWith(401, { detail: 'Invalid username or password.' })
    await act(async () => {
      await apiClient.post('/auth/login', {}).catch(() => {})
    })

    // Still on the protected page — login failures are not session expiry.
    expect(screen.getByText('protected-home')).toBeInTheDocument()
    expect(screen.queryByText('login-page')).not.toBeInTheDocument()
  })
})
