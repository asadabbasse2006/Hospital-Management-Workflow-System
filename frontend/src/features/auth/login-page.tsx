import { LoaderCircle } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { FormField } from '@/components/common/form-field'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/services/api-client'
import { useAuth } from './use-auth'

/** Only same-origin absolute paths are valid post-login destinations. */
function redirectTarget(state: unknown): string | null {
  const from = (state as { from?: unknown } | null)?.from
  if (
    typeof from === 'string' &&
    from.startsWith('/') &&
    !from.startsWith('//') &&
    from !== '/login'
  ) {
    return from
  }
  return null
}

function describeLoginError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return 'Unable to reach the server. Check your connection and try again.'
    }
    if (error.status === 429) {
      return 'Too many sign-in attempts. Please wait a moment and try again.'
    }
    // ApiError.message carries the backend's safe `detail` string
    // (e.g. "Invalid username or password.", "Account is deactivated.") —
    // never stack traces or internals.
    return error.message
  }
  return 'Sign-in failed. Please try again.'
}

/**
 * Standalone sign-in page (outside the app shell). On success the session
 * cookie is set by the browser and the in-memory CSRF token by the auth
 * service; the auth provider state is updated via the query cache.
 */
export function LoginPage() {
  const { isAuthenticated, isLoading, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const target = redirectTarget(location.state)

  // Hooks above; early returns below.
  if (isLoading) {
    return (
      <main className="flex min-h-svh items-center justify-center bg-background p-4">
        <p className="text-sm text-muted-foreground" role="status">
          Restoring session…
        </p>
      </main>
    )
  }

  if (isAuthenticated) {
    return <Navigate to={target ?? '/'} replace />
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return

    const trimmedUsername = username.trim()
    if (trimmedUsername.length < 3) {
      setError('Enter your username.')
      return
    }
    if (!password) {
      setError('Enter your password.')
      return
    }

    setPending(true)
    setError(null)
    try {
      await login(trimmedUsername, password)
      navigate(target ?? '/', { replace: true })
    } catch (err) {
      setError(describeLoginError(err))
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-background p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <div
            className="mb-2 flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
            </svg>
          </div>
          <CardTitle className="text-xl">Hospital Workflow Management System</CardTitle>
          <CardDescription>Sign in to continue</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <FormField label="Username" htmlFor="login-username" required>
              <Input
                id="login-username"
                name="username"
                autoComplete="username"
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={pending}
              />
            </FormField>
            <FormField label="Password" htmlFor="login-password" required>
              <Input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={pending}
              />
            </FormField>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending && (
                <LoaderCircle className="animate-spin" aria-hidden="true" />
              )}
              {pending ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
