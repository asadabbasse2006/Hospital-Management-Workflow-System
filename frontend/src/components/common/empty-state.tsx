import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export interface EmptyStateProps {
  title?: string
  description?: string
  /** Optional leading icon; defaults to a neutral inbox glyph. */
  icon?: ReactNode
  /** Optional call-to-action (button, link) rendered below the text. */
  action?: ReactNode
  className?: string
}

/**
 * Centered placeholder for empty lists, tables, and search results.
 */
export function EmptyState({
  title = 'No records found',
  description,
  icon,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2 px-4 py-10 text-center',
        className,
      )}
    >
      <div className="mb-1 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        {icon ?? <Inbox aria-hidden className="size-5" />}
      </div>
      <p className="text-card-title text-foreground">{title}</p>
      {description && (
        <p className="max-w-sm text-sm text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
