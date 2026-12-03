import axios, {
  AxiosError,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, apiClient, setUnauthorizedHandler } from './api-client'
import { clearCsrfToken, setCsrfToken } from './csrf'
import { env } from '@/lib/env'

/**
 * All HTTP traffic is intercepted by a fake Axios adapter — no real backend
 * requests are made. The adapter captures the final request config (after
 * request interceptors ran) and returns a canned response.
 */

interface CapturedRequest {
  config: InternalAxiosRequestConfig
}

let captured: CapturedRequest[] = []
let responder: (config: InternalAxiosRequestConfig) => AxiosResponse

const fakeAdapter: AxiosAdapter = async (config) => {
  captured.push({ config })
  const response = await responder(config)
  // Real adapters reject non-2xx via settle()/validateStatus; mimic that so
  // the response interceptor's error path is exercised.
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
  captured = []
  responder = respondWith(200, { ok: true })
  apiClient.defaults.adapter = fakeAdapter
  clearCsrfToken()
  setUnauthorizedHandler(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

afterAll(() => {
  apiClient.defaults.adapter = originalAdapter
})

describe('apiClient configuration', () => {
  it('uses the validated env API base URL', () => {
    expect(apiClient.defaults.baseURL).toBe(env.apiBaseUrl)
  })

  it('sends cookies for session auth (withCredentials)', () => {
    expect(apiClient.defaults.withCredentials).toBe(true)
  })

  it('sends Accept: application/json by default', () => {
    expect(
      axios.AxiosHeaders.from(apiClient.defaults.headers).get('accept'),
    ).toBe('application/json')
  })
})

describe('CSRF request header', () => {
  it('attaches X-CSRF-Token to mutation requests when a token is held', async () => {
    setCsrfToken('test-csrf-token')
    await apiClient.post('/visits/1/status', { status: 'Completed' })

    const headers = captured[0].config.headers
    expect(headers.get('X-CSRF-Token')).toBe('test-csrf-token')
  })

  it('does not attach the header to GET requests', async () => {
    setCsrfToken('test-csrf-token')
    await apiClient.get('/patients')

    expect(captured[0].config.headers.get('X-CSRF-Token')).toBeFalsy()
  })

  it('does not attach the header when no token is stored', async () => {
    await apiClient.post('/visits/1/status', { status: 'Completed' })

    expect(captured[0].config.headers.get('X-CSRF-Token')).toBeFalsy()
  })

  it('honours skipCsrf on mutation requests', async () => {
    setCsrfToken('test-csrf-token')
    await apiClient.post('/auth/csrf', {}, { skipCsrf: true })

    expect(captured[0].config.headers.get('X-CSRF-Token')).toBeFalsy()
  })
})

describe('error normalization', () => {
  it('rejects with ApiError carrying the HTTP status and detail string', async () => {
    responder = respondWith(422, { detail: 'Discount cannot exceed subtotal.' })

    const error = await apiClient.get('/billing/invoices').catch((e) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toBeInstanceOf(Error)
    expect(error.status).toBe(422)
    expect(error.message).toBe('Discount cannot exceed subtotal.')
  })

  it('formats FastAPI validation-error arrays into a readable message', async () => {
    responder = respondWith(422, {
      detail: [
        { loc: ['body', 'amount'], msg: 'Input should be greater than 0' },
      ],
    })

    const error = await apiClient.post('/billing/payments', {}).catch((e) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.message).toContain('amount')
    expect(error.message).toContain('Input should be greater than 0')
  })

  it('falls back to a generic message for non-JSON error bodies', async () => {
    responder = respondWith(500, 'Internal Server Error')

    const error = await apiClient.get('/dashboard').catch((e) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(500)
    expect(error.message).toBe('Request failed (500).')
  })
})

describe('401 handling', () => {
  it('invokes the registered unauthorized handler exactly once per response', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    responder = respondWith(401, { detail: 'Authentication required.' })

    await apiClient.get('/patients').catch(() => {})

    expect(handler).toHaveBeenCalledTimes(1)
    // No automatic retry: the adapter saw exactly one request.
    expect(captured).toHaveLength(1)
  })

  it('does not invoke the handler for auth endpoints (e.g. login failures)', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    responder = respondWith(401, { detail: 'Invalid username or password.' })

    await apiClient.post('/auth/login', {}).catch(() => {})

    expect(handler).not.toHaveBeenCalled()
  })

  it('still rejects with ApiError after notifying the handler', async () => {
    responder = respondWith(401, { detail: 'Session is invalid or expired.' })

    const error = await apiClient.get('/patients').catch((e) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(401)
  })
})
