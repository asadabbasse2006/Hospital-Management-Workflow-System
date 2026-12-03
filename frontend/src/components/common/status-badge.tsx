import type { ComponentProps } from 'react'

import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

/**
 * Semantic workflow-status badge.
 *
 * Maps backend status strings (e.g. "Partially Dispensed", "With Doctor") to
 * the `--status-*` design tokens defined in index.css. Unknown statuses fall
 * back to a neutral muted style — the map is data, so new backend statuses
 * only need an entry here (and a token if a new hue is required).
 *
 * These are visual tokens only; they do not encode or enforce workflow rules.
 */

/** status key (kebab-case) → literal Tailwind classes using status tokens. */
const STATUS_CLASSES: Record<string, string> = {
  pending: 'border-status-pending/30 bg-status-pending/10 text-status-pending',
  booked: 'border-status-booked/30 bg-status-booked/10 text-status-booked',
  arrived: 'border-status-arrived/30 bg-status-arrived/10 text-status-arrived',
  completed:
    'border-status-completed/30 bg-status-completed/10 text-status-completed',
  'in-progress':
    'border-status-in-progress/30 bg-status-in-progress/10 text-status-in-progress',
  cancelled:
    'border-status-cancelled/30 bg-status-cancelled/10 text-status-cancelled',
  active: 'border-status-active/30 bg-status-active/10 text-status-active',
  inactive:
    'border-status-inactive/30 bg-status-inactive/10 text-status-inactive',
  draft: 'border-status-draft/30 bg-status-draft/10 text-status-draft',
  issued: 'border-status-issued/30 bg-status-issued/10 text-status-issued',
  unpaid: 'border-status-unpaid/30 bg-status-unpaid/10 text-status-unpaid',
  'partially-paid':
    'border-status-partially-paid/30 bg-status-partially-paid/10 text-status-partially-paid',
  'partially-dispensed':
    'border-status-partially-dispensed/30 bg-status-partially-dispensed/10 text-status-partially-dispensed',
  'partially-received':
    'border-status-partially-received/30 bg-status-partially-received/10 text-status-partially-received',
  paid: 'border-status-paid/30 bg-status-paid/10 text-status-paid',
  received:
    'border-status-received/30 bg-status-received/10 text-status-received',
  finalized:
    'border-status-finalized/30 bg-status-finalized/10 text-status-finalized',
  ordered: 'border-status-ordered/30 bg-status-ordered/10 text-status-ordered',
  emergency:
    'border-status-emergency/30 bg-status-emergency/10 text-status-emergency',
  normal: 'border-status-normal/30 bg-status-normal/10 text-status-normal',
  receptionist:
    'border-status-receptionist/30 bg-status-receptionist/10 text-status-receptionist',
  visits: 'border-status-visits/30 bg-status-visits/10 text-status-visits',
  'with-doctor':
    'border-status-with-doctor/30 bg-status-with-doctor/10 text-status-with-doctor',
  'lab-tests':
    'border-status-lab-tests/30 bg-status-lab-tests/10 text-status-lab-tests',
  pharmacy: 'border-status-pharmacy/30 bg-status-pharmacy/10 text-status-pharmacy',
  printing: 'border-status-printing/30 bg-status-printing/10 text-status-printing',
  'pending-verification':
    'border-status-pending-verification/30 bg-status-pending-verification/10 text-status-pending-verification',
  'reverification-requested':
    'border-status-reverification-requested/30 bg-status-reverification-requested/10 text-status-reverification-requested',
  'specimen-collected':
    'border-status-specimen-collected/30 bg-status-specimen-collected/10 text-status-specimen-collected',
}

const FALLBACK_CLASSES =
  'border-border bg-muted text-muted-foreground'

/** "Partially Dispensed" / "partially_dispensed" → "partially-dispensed" */
export function statusKey(status: string): string {
  return status
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export interface StatusBadgeProps extends ComponentProps<typeof Badge> {
  /** Backend status string, e.g. "Completed", "With Doctor". */
  status: string
}

export function StatusBadge({ status, className, ...props }: StatusBadgeProps) {
  const key = statusKey(status)
  return (
    <Badge
      variant="outline"
      data-status={key}
      className={cn(STATUS_CLASSES[key] ?? FALLBACK_CLASSES, className)}
      {...props}
    >
      {status}
    </Badge>
  )
}
