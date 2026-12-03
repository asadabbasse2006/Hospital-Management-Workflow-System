import { LoaderCircle } from 'lucide-react'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export interface LoadingStateProps {
  /** Visible label for the spinner variant. */
  label?: string
  /**
   * When > 0, renders a skeleton block of `rows` × `columns` cells instead
   * of the spinner — suitable for table/list placeholders.
   */
  rows?: number
  columns?: number
  className?: string
}

/**
 * Consistent loading indicator. Defaults to a centered spinner with a
 * polite live-region label; pass `rows`/`columns` for skeleton layouts.
 */
export function LoadingState({
  label = 'Loading…',
  rows = 0,
  columns = 4,
  className,
}: LoadingStateProps) {
  if (rows > 0) {
    return (
      <div
        role="status"
        aria-label={label}
        className={cn('flex flex-col gap-2', className)}
      >
        <span className="sr-only">{label}</span>
        {Array.from({ length: rows }, (_, rowIndex) => (
          <div key={rowIndex} className="flex gap-3">
            {Array.from({ length: columns }, (_, colIndex) => (
              <Skeleton
                key={colIndex}
                className={cn('h-8 flex-1', colIndex === 0 && 'max-w-24')}
              />
            ))}
          </div>
        ))}
      </div>
    )
  }

  return (
    <div
      role="status"
      className={cn(
        'flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground',
        className,
      )}
    >
      <LoaderCircle aria-hidden className="size-4 animate-spin" />
      <span>{label}</span>
    </div>
  )
}
