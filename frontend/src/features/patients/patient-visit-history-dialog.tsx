import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, History, LoaderCircle, TriangleAlert } from 'lucide-react'
import { useState } from 'react'

import { DataTable, type DataTableColumn } from '@/components/common/data-table'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ApiError } from '@/services/api-client'
import {
  getPatientVisitHistory,
  VISIT_HISTORY_PAGE_SIZE,
  type PatientRead,
  type PatientVisitHistoryItem,
} from './patient-service'

function formatDateTime(value: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
}

const COLUMNS: DataTableColumn<PatientVisitHistoryItem>[] = [
  { id: 'visit', header: 'Visit ID', cell: (v) => v.visit_id },
  {
    id: 'created',
    header: 'Date / Time',
    cell: (v) => formatDateTime(v.created_at),
  },
  { id: 'doctor', header: 'Doctor', cell: (v) => v.doctor_name },
  {
    id: 'priority',
    header: 'Priority',
    cell: (v) => <StatusBadge status={v.priority} />,
  },
  {
    id: 'status',
    header: 'Status',
    cell: (v) => <StatusBadge status={v.status} />,
  },
  {
    id: 'closed',
    header: 'Closed',
    cell: (v) => formatDateTime(v.closed_at),
  },
]

export interface PatientVisitHistoryDialogProps {
  patient: PatientRead | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 'Admin' | 'Receptionist' | 'Doctor' — controls empty-state wording. */
  role: string | undefined
}

/**
 * Read-only visit history for a directory row. Fetches lazily while open
 * via ['patients', id, 'visits', {limit, offset}]; resets to page 1 when a
 * different patient is selected so stale pages never bleed across.
 */
export function PatientVisitHistoryDialog({
  patient,
  open,
  onOpenChange,
  role,
}: PatientVisitHistoryDialogProps) {
  const [offset, setOffset] = useState(0)

  // Reset pagination whenever a different patient is opened — adjusted
  // during render (React-endorsed) so a stale page never bleeds across.
  const patientKey = patient?.patient_id
  const [prevPatientKey, setPrevPatientKey] = useState(patientKey)
  if (prevPatientKey !== patientKey) {
    setPrevPatientKey(patientKey)
    setOffset(0)
  }

  const historyQuery = useQuery({
    queryKey: [
      'patients',
      patient?.patient_id,
      'visits',
      { limit: VISIT_HISTORY_PAGE_SIZE, offset },
    ],
    queryFn: () =>
      getPatientVisitHistory(
        patient!.patient_id,
        VISIT_HISTORY_PAGE_SIZE,
        offset,
      ),
    enabled: open && patient !== null,
  })

  const page = historyQuery.data
  const items = page?.items ?? []
  const total = page?.total ?? 0
  const currentPage = Math.floor(offset / VISIT_HISTORY_PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(total / VISIT_HISTORY_PAGE_SIZE))
  const isDoctor = role === 'Doctor'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Visit history</DialogTitle>
          <DialogDescription>
            {patient
              ? `${patient.patient_name} · ${patient.patient_id}`
              : 'Previous visits for this patient.'}
          </DialogDescription>
        </DialogHeader>

        {historyQuery.isPending ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
            Loading visit history…
          </div>
        ) : historyQuery.isError ? (
          historyQuery.error instanceof ApiError &&
          historyQuery.error.status === 403 ? (
            <EmptyState
              icon={<History />}
              title="Access denied"
              description="Your role does not have access to patient visit history."
            />
          ) : historyQuery.error instanceof ApiError &&
            historyQuery.error.status === 404 ? (
            <EmptyState
              icon={<History />}
              title="Patient not found"
              description="This patient record is not available."
            />
          ) : (
            <EmptyState
              icon={<TriangleAlert />}
              title="Could not load visit history"
              description="Something went wrong. Please try again."
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void historyQuery.refetch()}
                >
                  Retry
                </Button>
              }
            />
          )
        ) : items.length === 0 ? (
          <EmptyState
            icon={<History />}
            title="No visits found"
            description={
              isDoctor
                ? 'No visits assigned to you were found for this patient.'
                : 'There are no recorded visits for this patient.'
            }
          />
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground" role="status">
              {total} visit{total === 1 ? '' : 's'} · page {currentPage} of{' '}
              {totalPages}
            </p>
            <DataTable
              columns={COLUMNS}
              data={items}
              getRowKey={(v) => v.visit_id}
              caption="Patient visit history"
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={offset === 0 || historyQuery.isFetching}
                onClick={() =>
                  setOffset((o) => Math.max(0, o - VISIT_HISTORY_PAGE_SIZE))
                }
              >
                <ChevronLeft aria-hidden />
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  offset + VISIT_HISTORY_PAGE_SIZE >= total ||
                  historyQuery.isFetching
                }
                onClick={() =>
                  setOffset((o) => o + VISIT_HISTORY_PAGE_SIZE)
                }
              >
                Next
                <ChevronRight aria-hidden />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
