import { useLocation } from 'react-router-dom'

import { BreadcrumbTrail } from '@/components/common/breadcrumb-trail'
import { breadcrumbsForPath } from './navigation'

/**
 * Route-derived breadcrumbs for the top navigation. Labels come from the
 * centralized navigation config — never raw paths. On small screens only
 * the current page crumb is shown to keep the bar compact.
 */
export function AppBreadcrumbs({ className }: { className?: string }) {
  const { pathname } = useLocation()
  return (
    <BreadcrumbTrail
      crumbs={breadcrumbsForPath(pathname)}
      mobileCurrentOnly
      className={className}
    />
  )
}
