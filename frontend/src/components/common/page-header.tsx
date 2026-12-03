import type { ReactNode } from 'react'

import {
  BreadcrumbTrail,
  type BreadcrumbCrumb,
} from '@/components/common/breadcrumb-trail'
import { cn } from '@/lib/utils'

export type PageHeaderCrumb = BreadcrumbCrumb

export interface PageHeaderProps {
  title: string
  description?: string
  /** Optional breadcrumb trail; the last item is treated as the current page. */
  breadcrumbs?: BreadcrumbCrumb[]
  /** Right-aligned action area (buttons, menus, etc.). */
  actions?: ReactNode
  className?: string
}

/**
 * Standard page header: optional breadcrumbs, title, description, and an
 * action slot. Used at the top of every module screen for consistency.
 */
export function PageHeader({
  title,
  description,
  breadcrumbs,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn('flex flex-col gap-3', className)}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <BreadcrumbTrail crumbs={breadcrumbs} />
      )}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-page-title text-foreground">{title}</h1>
          {description && (
            <p className="text-sm text-muted-foreground">{description}</p>
          )}
        </div>
        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {actions}
          </div>
        )}
      </div>
    </header>
  )
}
