import { ShieldX } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { homePathForRole } from '@/components/layout/navigation'
import { useAuth } from './use-auth'

/**
 * Shown when an authenticated user navigates directly to a module their
 * role has no verified access to. This is a UX courtesy only — the backend
 * remains the real authorization boundary; no backend details are exposed.
 */
export function AccessDeniedPage() {
  const { user } = useAuth()
  const home = homePathForRole(user?.role)

  return (
    <main className="flex min-h-[60vh] items-center justify-center p-4">
      <Card className="w-full max-w-md text-center">
        <CardHeader className="items-center">
          <div
            className="mb-2 flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground"
            aria-hidden="true"
          >
            <ShieldX className="size-6" />
          </div>
          <CardTitle>Access denied</CardTitle>
          <CardDescription>
            Your role does not have access to this page. If you believe this
            is a mistake, contact your administrator.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link to={home}>Back to dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  )
}
