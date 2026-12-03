import {
  AxiosError,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'

import { apiClient } from './api-client'
import {
  clearCsrfToken,
  ensureCsrfToken,
  getCsrfToken,
  setCsrfToken,
} from './csrf'

/**
 * CSRF service tests. HTTP is faked through a custom Axios adapter on the
 * shared apiClient — no real backend requests, no credentials.
 */

let requestCount = 0
let responder: (config: InternalAxiosRequestConfig) => AxiosResponse

const fakeAdapter: AxiosAdapter = async (config) => {
  requestCount += 1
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

function respondWith(
  status: number,
  data: unknown = {},
): (config: InternalAxiosRequestConfig) => AxiosResponse {
  return (config) => ({
    data,
    status,
    statusText: '',
    headers: {},
    config,
  })
}

const originalAdapter = apiClient.defaults.adapter

beforeEach(() => {
  requestCount = 0
  responder = respondWith(200, { csrf_token: 'server-issued-token' })
  apiClient.defaults.adapter = fakeAdapter
  clearCsrfToken()
})

afterEach(() => {
  clearCsrfToken()
})

afterAll(() => {
  apiClient.defaults.adapter = originalAdapter
})

describe('token storage', () => {
  it('stores and returns the token in memory', () => {
    expect(getCsrfToken()).toBeNull()
    setCsrfToken('abc123')
    expect(getCsrfToken()).toBe('abc123')
  })

  it('clears the stored token', () => {
    setCsrfToken('abc123')
    clearCsrfToken()
    expect(getCsrfToken()).toBeNull()
  })
})

describe('ensureCsrfToken', () => {
  it('fetches the token from GET /auth/csrf and caches it', async () => {
    const token = await ensureCsrfToken()

    expect(token).toBe('server-issued-token')
    expect(getCsrfToken()).toBe('server-issued-token')
    expect(requestCount).toBe(1)

    // Second call is served from memory — no extra request.
    await expect(ensureCsrfToken()).resolves.toBe('server-issued-token')
    expect(requestCount).toBe(1)
  })

  it('deduplicates concurrent fetches into a single request', async () => {
    const [a, b, c] = await Promise.all([
      ensureCsrfToken(),
      ensureCsrfToken(),
      ensureCsrfToken(),
    ])

    expect(a).toBe('server-issued-token')
    expect(b).toBe('server-issued-token')
    expect(c).toBe('server-issued-token')
    expect(requestCount).toBe(1)
  })

  it('propagates fetch failures and allows a later retry', async () => {
    responder = respondWith(500, { detail: 'boom' })

    await expect(ensureCsrfToken()).rejects.toThrow()
    expect(getCsrfToken()).toBeNull()
    expect(requestCount).toBe(1)

    // The pending promise was reset — a subsequent call retries.
    responder = respondWith(200, { csrf_token: 'recovered-token' })
    await expect(ensureCsrfToken()).resolves.toBe('recovered-token')
    expect(requestCount).toBe(2)
  })

  it('rejects when the response has no csrf_token field', async () => {
    responder = respondWith(200, {})

    await expect(ensureCsrfToken()).rejects.toThrow(
      'did not return a CSRF token',
    )
    expect(getCsrfToken()).toBeNull()
  })
})
