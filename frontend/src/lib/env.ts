/**
 * Central, validated access to Vite environment configuration.
 *
 * Only non-secret, public values may be exposed through VITE_* variables —
 * anything here is bundled into the client and visible to browsers.
 */

const DEV_API_BASE_URL = 'http://127.0.0.1:8000/api/v1'

function resolveApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL?.trim()

  if (!raw) {
    if (import.meta.env.PROD) {
      throw new Error(
        'VITE_API_BASE_URL is required for production builds. ' +
          'Set it in frontend/.env (see .env.example).',
      )
    }
    return DEV_API_BASE_URL
  }

  // Same-origin deployments (the FastAPI backend serves this SPA from
  // frontend/dist) use a root-relative API path such as "/api/v1".
  if (raw.startsWith('/')) {
    if (raw.includes('..')) {
      throw new Error(
        `VITE_API_BASE_URL must not contain "..": "${raw}".`,
      )
    }
    return raw.replace(/\/+$/, '') || '/'
  }

  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error(
      `VITE_API_BASE_URL is not a valid URL: "${raw}". ` +
        'Expected e.g. http://127.0.0.1:8000/api/v1',
    )
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `VITE_API_BASE_URL must use http(s), got "${parsed.protocol}".`,
    )
  }

  return raw.replace(/\/+$/, '')
}

export const env = {
  /** Base URL for all backend API calls, e.g. http://127.0.0.1:8000/api/v1 */
  apiBaseUrl: resolveApiBaseUrl(),
  isDev: import.meta.env.DEV,
  isProd: import.meta.env.PROD,
} as const
