import { Construction } from 'lucide-react'

import { PageHeader } from '@/components/common/page-header'
import { EmptyState } from '@/components/common/empty-state'

export interface PlaceholderPageProps {
  /** Module name shown as the page title, e.g. "Patients". */
  title: string
  /** Navigation group the module belongs to, e.g. "Patient Services". */
  group?: string
}

/**
 * Controlled unavailable state for navigation entries whose module is not
 * implemented yet. Keeps routes real (breadcrumbs, deep links, and 404
 * behavior stay consistent) without pretending functionality exists.
 */
export function PlaceholderPage({ title, group }: PlaceholderPageProps) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={title}
        description={
          group ? `${group} module.` : 'Application module.'
        }
        breadcrumbs={
          group
            ? [{ label: group }, { label: title }]
            : [{ label: title }]
        }
      />
      <EmptyState
        icon={<Construction aria-hidden className="size-5" />}
        title={`${title} is not yet available`}
        description="This module is planned but not implemented yet. Check back in a future release."
      />
    </div>
  )
}
