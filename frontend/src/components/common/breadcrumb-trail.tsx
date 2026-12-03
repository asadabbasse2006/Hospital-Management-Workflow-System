import { Link } from 'react-router-dom'

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { cn } from '@/lib/utils'

export interface BreadcrumbCrumb {
  label: string
  /** Link target; omit for the current page or plain-text hierarchy levels. */
  to?: string
}

export interface BreadcrumbTrailProps {
  crumbs: BreadcrumbCrumb[]
  className?: string
  /**
   * Hide ancestor crumbs below the `sm` breakpoint so compact bars (the top
   * navbar on phones) show only the current page.
   */
  mobileCurrentOnly?: boolean
}

/**
 * Shared breadcrumb renderer used by PageHeader and the top navbar.
 * Last crumb = current page (`aria-current`), middle crumbs with `to` are
 * links, middle crumbs without `to` render as plain hierarchy text.
 */
export function BreadcrumbTrail({
  crumbs,
  className,
  mobileCurrentOnly = false,
}: BreadcrumbTrailProps) {
  return (
    <Breadcrumb className={cn('min-w-0', className)}>
      <BreadcrumbList className="flex-nowrap">
        {crumbs.map((crumb, index) => {
          const isLast = index === crumbs.length - 1
          return (
            <span
              key={`${crumb.label}-${index}`}
              className={cn(
                'contents',
                mobileCurrentOnly && !isLast && 'max-sm:hidden',
              )}
            >
              {index > 0 && (
                <BreadcrumbSeparator
                  className={mobileCurrentOnly ? 'max-sm:hidden' : undefined}
                />
              )}
              <BreadcrumbItem className="min-w-0">
                {isLast ? (
                  <BreadcrumbPage className="truncate">
                    {crumb.label}
                  </BreadcrumbPage>
                ) : crumb.to ? (
                  <BreadcrumbLink asChild>
                    <Link to={crumb.to} className="truncate">
                      {crumb.label}
                    </Link>
                  </BreadcrumbLink>
                ) : (
                  <span className="truncate text-muted-foreground">
                    {crumb.label}
                  </span>
                )}
              </BreadcrumbItem>
            </span>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
