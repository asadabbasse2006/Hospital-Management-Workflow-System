import { afterEach, describe, expect, it, vi } from 'vitest'

const DEV_DEFAULT = 'http://127.0.0.1:8000/api/v1'

async function loadEnv() {
  vi.resetModules()
  return await import('./env')
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('env.apiBaseUrl', () => {
  it('accepts a valid https URL and trims trailing slashes', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.hospital.example.com/api/v1/')
    const { env } = await loadEnv()
    expect(env.apiBaseUrl).toBe('https://api.hospital.example.com/api/v1')
  })

  it('accepts a valid http URL', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://127.0.0.1:8000/api/v1')
    const { env } = await loadEnv()
    expect(env.apiBaseUrl).toBe('http://127.0.0.1:8000/api/v1')
  })

  it('falls back to the dev default when unset', async () => {
    vi.stubEnv('VITE_API_BASE_URL', '')
    const { env } = await loadEnv()
    expect(env.apiBaseUrl).toBe(DEV_DEFAULT)
  })

  it('rejects a non-URL value', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'not-a-url')
    await expect(loadEnv()).rejects.toThrow('not a valid URL')
  })

  it('rejects non-http(s) protocols', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'ftp://files.example.com/api')
    await expect(loadEnv()).rejects.toThrow('must use http(s)')
  })

  it('accepts a same-origin root-relative path', async () => {
    vi.stubEnv('VITE_API_BASE_URL', '/api/v1/')
    const { env } = await loadEnv()
    expect(env.apiBaseUrl).toBe('/api/v1')
  })

  it('rejects a relative path containing ".."', async () => {
    vi.stubEnv('VITE_API_BASE_URL', '/api/../admin')
    await expect(loadEnv()).rejects.toThrow('must not contain')
  })
})
