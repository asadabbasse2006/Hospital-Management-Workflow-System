import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardList, RefreshCw, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { PageHeader } from '@/components/common/page-header'
import { DataTable, type DataTableColumn } from '@/components/common/data-table'
import { EmptyState } from '@/components/common/empty-state'
import { LoadingState } from '@/components/common/loading-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ApiError } from '@/services/api-client'
import { useAuth } from '@/features/auth/use-auth'
import {
  getVisitQueue,
  updateVisitStatus,
  type VisitQueueRead,
  type VisitStatusTransitionRequest,
} from './patient-service'
import {
  allowedTargets,
  type VisitTargetStatus,
} from './visit-transitions'

const QUEUE_KEY = ['visits', 'queue'] as const

function formatDateTime(value: string): string {
  const d = new Date(value)
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
}

const BASE_COLUMNS: DataTableColumn<VisitQueueRead>[] = [
  { id: 'visit', header: 'Visit ID', cell: (v) => v.visit_id },
  { id: 'patient', header: 'Patient ID', cell: (v) => v.patient_business_id },
  { id: 'name', header: 'Patient Name', cell: (v) => v.patient_name },
  // The queue payload carries only the doctor's users.id — no name lookup
  // endpoint is consumed here, so the raw id is shown honestly.
  { id: 'doctor', header: 'Doctor ID', cell: (v) => `#${v.doctor_id}` },
  {
    id: 'status',
    header: 'Status',
    cell: (v) => <StatusBadge status={v.status} />,
  },
  {
    id: 'priority',
    header: 'Priority',
    cell: (v) => <StatusBadge status={v.priority} />,
  },
  {
    id: 'created',
    header: 'Created',
    cell: (v) => formatDateTime(v.created_at),
  },
]

function QueueMessage({
  title,
  children,
  action,
}: {
  title: string
  children?: string
  action?: ReactNode
}) {
  return (
    <EmptyState
      icon={<ClipboardList />}
      title={title}
      description={children}
      action={action}
    />
  )
}

/**
 * Visit Queue — GET /patients/visits/queue. Read-only: the backend owns
 * role→status filtering (Admin sees all open stages; each department role
 * sees only its stage; Doctor sees own visits) and Emergency-first
 * ordering. Rows are intentionally not clickable — no patient/visit detail
 * endpoint exists.
 */
export function VisitQueuePage() {
  const { user } = useAuth()
  const role = user?.role
  const queryClient = useQueryClient()
  const [pending, setPending] = useState<{
    visit: VisitQueueRead
    target: VisitTargetStatus
  } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const queueQuery = useQuery({
    queryKey: QUEUE_KEY,
    queryFn: getVisitQueue,
  })

  const transition = useMutation({
    mutationFn: (vars: {
      visitId: string
      data: VisitStatusTransitionRequest
    }) => updateVisitStatus(vars.visitId, vars.data),
    retry: 0,
    onSuccess: (_data, vars) => {
      setNotice(
        `Visit ${vars.visitId} moved to ${vars.data.status}.`,
      )
      setPending(null)
      setActionError(null)
      void queryClient.invalidateQueries({ queryKey: QUEUE_KEY })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 403) {
        setActionError('Your role cannot perform this transition.')
      } else if (error instanceof ApiError && error.status === 404) {
        setActionError(
          'This visit could not be updated — it may no longer be available.',
        )
        void queryClient.invalidateQueries({ queryKey: QUEUE_KEY })
      } else if (error instanceof ApiError && error.status === 422) {
        setActionError('The transition was rejected as invalid.')
      } else {
        setActionError(
          error instanceof ApiError && error.status === 0
            ? 'Unable to reach the server. Check your connection and try again.'
            : 'The status update failed. Please try again.',
        )
      }
    },
  })

  const visits = queueQuery.data ?? []
  const isError = queueQuery.isError
  const error = queueQuery.error
  const denied = error instanceof ApiError && error.status === 403

  const columns: DataTableColumn<VisitQueueRead>[] = [
    ...BASE_COLUMNS,
    {
      id: 'actions',
      header: '',
      cell: (v) => {
        const targets = allowedTargets(v.status, role)
        if (targets.length === 0) return <span className="text-muted-foreground">—</span>
        return (
          <div className="flex flex-wrap gap-1">
            {targets.map((t) => (
              <Button
                key={t}
                type="button"
                variant="outline"
                size="sm"
                disabled={transition.isPending}
                onClick={() => {
                  setActionError(null)
                  setPending({ visit: v, target: t })
                }}
              >
                {t}
              </Button>
            ))}
          </div>
        )
      },
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Visit Queue"
        description="Open visits awaiting attention, ordered by priority."
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => void queueQuery.refetch()}
            disabled={queueQuery.isRefetching || queueQuery.isPending}
          >
            <RefreshCw
              className={queueQuery.isRefetching ? 'animate-spin' : undefined}
              aria-hidden
            />
            {queueQuery.isRefetching ? 'Refreshing…' : 'Refresh'}
          </Button>
        }
      />

      {notice && (
        <p
          role="status"
          className="rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-success"
        >
          {notice}
        </p>
      )}

      {queueQuery.isPending ? (
        <LoadingState label="Loading visit queue…" />
      ) : isError ? (
        denied ? (
          <QueueMessage title="Access denied">
            Your role does not have access to a visit queue.
          </QueueMessage>
        ) : (
          <QueueMessage
            title="Could not load the visit queue"
            action={
              <Button
                type="button"
                variant="outline"
                onClick={() => void queueQuery.refetch()}
              >
                <TriangleAlert aria-hidden />
                Retry
              </Button>
            }
          >
            Something went wrong while loading visits. Please try again.
          </QueueMessage>
        )
      ) : visits.length === 0 ? (
        <QueueMessage title="Queue is empty">
          There are no visits in your queue.
        </QueueMessage>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground" role="status">
            {visits.length} visit{visits.length === 1 ? '' : 's'} in queue
          </p>
          <DataTable
            columns={columns}
            data={visits}
            getRowKey={(v) => v.visit_id}
            caption="Visit queue"
          />
        </div>
      )}

      <Dialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !transition.isPending) setPending(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm status change</DialogTitle>
            <DialogDescription>
              {pending
                ? `${pending.visit.patient_name} · ${pending.visit.visit_id}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {pending && (
            <div className="flex flex-col gap-3 text-sm">
              <p>
                Move visit{' '}
                <span className="font-medium">{pending.visit.visit_id}</span>{' '}
                for{' '}
                <span className="font-medium">
                  {pending.visit.patient_name}
                </span>{' '}
                ({pending.visit.patient_business_id}) from{' '}
                <StatusBadge status={pending.visit.status} /> to{' '}
                <StatusBadge status={pending.target} />?
              </p>
              {actionError && (
                <p role="alert" className="text-sm text-destructive">
                  {actionError}
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPending(null)}
              disabled={transition.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={transition.isPending}
              onClick={() =>
                pending &&
                transition.mutate({
                  visitId: pending.visit.visit_id,
                  data: { status: pending.target },
                })
              }
            >
              {transition.isPending ? 'Updating…' : 'Confirm'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
