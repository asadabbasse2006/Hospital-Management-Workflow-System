import { PageHeader } from '@/components/common/page-header'
import { EmptyState } from '@/components/common/empty-state'
import { LayoutDashboard } from 'lucide-react'

/**
 * Dashboard placeholder — the real metrics dashboard arrives in a later
 * phase. Kept as a clear "not yet implemented" state rather than fake data.
 */
export function DashboardPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Dashboard"
        description="Overview of hospital operations, queues, and pending work."
      />
      <EmptyState
        icon={<LayoutDashboard aria-hidden className="size-5" />}
        title="Dashboard coming soon"
        description="Operational metrics and summaries will appear here once the dashboard module is implemented."
      />
    </div>
  )
}
