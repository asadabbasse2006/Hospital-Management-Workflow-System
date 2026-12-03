import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/services/api-client'
import { apiClient } from '@/services/api-client'
import { clearCsrfToken, ensureCsrfToken, setCsrfToken } from '@/services/csrf'
import { fetchMe, login, logout } from './auth-service'

/**
 * auth-service is tested against a mocked apiClient + csrf store — the
 * contract under test is request shape and token lifecycle, not HTTP.
 */

vi.mock('@/services/api-client', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/services/api-client')>()
  return {
    ...actual,
    apiClient: { get: vi.fn(), post: vi.fn() },
  }
})

vi.mock('@/services/csrf', () => ({
  setCsrfToken: vi.fn(),
  clearCsrfToken: vi.fn(),
  ensureCsrfToken: vi.fn(),
}))

const mockedGet = vi.mocked(apiClient.get)
const mockedPost = vi.mocked(apiClient.post)
const mockedSetCsrf = vi.mocked(setCsrfToken)
const mockedClearCsrf = vi.mocked(clearCsrfToken)
const mockedEnsureCsrf = vi.mocked(ensureCsrfToken)

const USER = {
  id: 7,
  username: 'nurse.ali',
  full_name: 'Nurse Ali',
  role: 'Receptionist',
  department_id: 2,
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedEnsureCsrf.mockResolvedValue('csrf-token')
})

describe('login', () => {
  it('POSTs credentials to /auth/login and stores the returned CSRF token', async () => {
    mockedPost.mockResolvedValue({
      data: { user: USER, csrf_token: 'csrf-from-login' },
    } as never)

    const user = await login('nurse.ali', 's3cret')

    expect(mockedPost).toHaveBeenCalledWith('/auth/login', {
      username: 'nurse.ali',
      password: 's3cret',
    })
    expect(mockedSetCsrf).toHaveBeenCalledWith('csrf-from-login')
    expect(user).toEqual(USER)
  })

  it('propagates ApiError(401) for invalid credentials without storing a token', async () => {
    mockedPost.mockRejectedValue(
      new ApiError(401, 'Invalid username or password.'),
    )

    await expect(login('nurse.ali', 'wrong')).rejects.toMatchObject({
      status: 401,
      message: 'Invalid username or password.',
    })
    expect(mockedSetCsrf).not.toHaveBeenCalled()
  })
})

describe('fetchMe', () => {
  it('GETs /auth/me and returns the user', async () => {
    mockedGet.mockResolvedValue({ data: USER } as never)

    await expect(fetchMe()).resolves.toEqual(USER)
    expect(mockedGet).toHaveBeenCalledWith('/auth/me')
  })

  it('propagates ApiError(401) when unauthenticated', async () => {
    mockedGet.mockRejectedValue(
      new ApiError(401, 'Session is invalid or expired.'),
    )

    await expect(fetchMe()).rejects.toMatchObject({ status: 401 })
  })
})

describe('logout', () => {
  it('ensures a CSRF token, POSTs /auth/logout, then clears the token', async () => {
    mockedPost.mockResolvedValue({ data: { status: 'logged_out' } } as never)

    await logout()

    expect(mockedEnsureCsrf).toHaveBeenCalledTimes(1)
    expect(mockedPost).toHaveBeenCalledWith('/auth/logout')
    expect(mockedClearCsrf).toHaveBeenCalledTimes(1)
  })

  it('does not clear the CSRF token when the request fails', async () => {
    mockedPost.mockRejectedValue(new ApiError(500, 'Request failed (500).'))

    await expect(logout()).rejects.toMatchObject({ status: 500 })
    expect(mockedClearCsrf).not.toHaveBeenCalled()
  })

  it('propagates a 401 from token refresh without attempting logout', async () => {
    mockedEnsureCsrf.mockRejectedValue(
      new ApiError(401, 'Session is invalid or expired.'),
    )

    await expect(logout()).rejects.toMatchObject({ status: 401 })
    expect(mockedPost).not.toHaveBeenCalled()
  })
})
