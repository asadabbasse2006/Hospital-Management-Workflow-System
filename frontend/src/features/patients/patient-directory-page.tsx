import { useQuery } from '@tanstack/react-query'
import { History, SearchX, UserPlus, Users } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { DataTable, type DataTableColumn } from '@/components/common/data-table'
import { EmptyState } from '@/components/common/empty-state'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { SearchInput } from '@/components/common/search-input'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/services/api-client'
import { useAuth } from '@/features/auth/use-auth'
import { searchPatients, type PatientRead } from './patient-service'
import { EditPatientDialog } from './edit-patient-dialog'
import { NewVisitDialog } from './new-visit-dialog'
import { PatientVisitHistoryDialog } from './patient-visit-history-dialog'

const SEARCH_KEY = (term: string) => ['patients', 'search', term] as const

/** Backend hard cap — contract §1/§5. Never imply more results exist. */
const MAX_RESULTS = 20

function formatDate(value: string | null): string {
  if (!value) return '—'
  const d = new Date(`${value}T00:00:00`)
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
}

function orDash(value: string | null | undefined): string {
  return value && value.trim() ? value : '—'
}

const COLUMNS: DataTableColumn<PatientRead>[] = [
  {
    id: 'patient_id',
    header: 'Patient ID',
    cell: (p) => <span className="font-medium">{p.patient_id}</span>,
  },
  { id: 'name', header: 'Name', cell: (p) => p.patient_name },
  { id: 'cnic', header: 'CNIC', cell: (p) => orDash(p.cnic) },
  { id: 'phone', header: 'Phone', cell: (p) => orDash(p.phone) },
  { id: 'gender', header: 'Gender', cell: (p) => orDash(p.gender) },
  {
    id: 'dob',
    header: 'Date of birth',
    cell: (p) => formatDate(p.date_of_birth),
  },
]

function SearchError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  if (error instanceof ApiError && error.status === 403) {
    return (
      <EmptyState
        icon={<SearchX />}
        title="Access denied"
        description="Your role does not have permission to search patient records."
      />
    )
  }
  return (
    <EmptyState
      icon={<SearchX />}
      title="Search failed"
      description="The patient directory could not be reached. Check your connection and try again."
      action={
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      }
    />
  )
}

/**
 * Patient Directory — the only patient read path the backend exposes
 * (GET /patients/search). Search is explicit (submit/Enter): no debounce,
 * no requests for empty input, no pagination — the backend returns at
 * most 20 matches.
 */
export function PatientDirectoryPage() {
  const { user } = useAuth()
  // Registration is Receptionist/Admin only — hide the action for other
  // roles that can still search (e.g. Doctor).
  const canRegister =
    user?.role === 'Admin' || user?.role === 'Receptionist'
  const [input, setInput] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [editing, setEditing] = useState<PatientRead | null>(null)
  const [newVisitFor, setNewVisitFor] = useState<PatientRead | null>(null)
  const [savedMessage, setSavedMessage] = useState<string | null>(null)
  // Return visits are Receptionist/Admin only per the backend contract.
  const canCreateVisit = user?.role === 'Admin' || user?.role === 'Receptionist'
  // Visit history mirrors the approved backend policy: Admin, Receptionist,
  // and Doctor (scoped to own visits). Department roles get a guaranteed
  // 403, so the action stays hidden for them.
  const canViewHistory =
    user?.role === 'Admin' ||
    user?.role === 'Receptionist' ||
    user?.role === 'Doctor'
  const [historyFor, setHistoryFor] = useState<PatientRead | null>(null)

  const term = submitted.trim()
  const query = useQuery({
    queryKey: SEARCH_KEY(term),
    queryFn: () => searchPatients(term),
    enabled: term.length > 0,
    // Search results are user-scoped (Doctors see own patients) — keep the
    // default 30s staleTime; never cache indefinitely.
    staleTime: 30_000,
  })

  const hasSearched = term.length > 0
  const patients = query.data ?? []
  const capped = patients.length >= MAX_RESULTS

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(input)
  }

  function handleClear() {
    setInput('')
    setSubmitted('')
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Patient Management"
        description="Search the patient directory by patient ID, CNIC, or phone number."
        breadcrumbs={[{ label: 'Patient Services' }, { label: 'Patients' }]}
        actions={
          canRegister ? (
            <Button asChild>
              <Link to="/patients/register">
                <UserPlus aria-hidden />
                Register patient
              </Link>
            </Button>
          ) : undefined
        }
      />

      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
        role="search"
      >
        <FormField
          label="Search patients"
          htmlFor="patient-search"
          className="flex-1"
        >
          <SearchInput
            id="patient-search"
            value={input}
            onValueChange={setInput}
            placeholder="Patient ID, CNIC, or phone number"
            aria-label="Search patients by patient ID, CNIC, or phone"
          />
        </FormField>
        <div className="flex gap-2">
          <Button type="submit" disabled={!input.trim()}>
            Search
          </Button>
          {hasSearched && (
            <Button type="button" variant="outline" onClick={handleClear}>
              Clear
            </Button>
          )}
        </div>
      </form>

      {!hasSearched ? (
        <EmptyState
          icon={<Users />}
          title="Search for a patient"
          description="Enter a patient ID, CNIC, or phone number to look up a record. The directory shows up to 20 matching patients."
        />
      ) : query.isPending ? (
        <div
          className="rounded-lg border border-border bg-card p-6"
          role="status"
          aria-label="Searching patients"
        >
          <p className="text-sm text-muted-foreground">Searching…</p>
        </div>
      ) : query.isError ? (
        <SearchError error={query.error} onRetry={() => query.refetch()} />
      ) : patients.length === 0 ? (
        <EmptyState
          icon={<SearchX />}
          title="No matching patients"
          description={`No patients matched "${term}". Check the patient ID, CNIC, or phone number and try again.`}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {savedMessage && (
            <p
              role="status"
              className="rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-success"
            >
              {savedMessage}
            </p>
          )}
          <p className="text-sm text-muted-foreground" role="status">
            {patients.length} result{patients.length === 1 ? '' : 's'}
            {capped ? ` — showing the first ${MAX_RESULTS}` : ''}
          </p>
          <DataTable
            columns={[
              ...COLUMNS,
              {
                id: 'actions',
                header: '',
                cell: (p) => (
                  <div className="flex items-center gap-1">
                    {canCreateVisit && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSavedMessage(null)
                          setNewVisitFor(p)
                        }}
                      >
                        New visit
                      </Button>
                    )}
                    {canViewHistory && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSavedMessage(null)
                          setHistoryFor(p)
                        }}
                      >
                        <History aria-hidden />
                        Visit History
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setSavedMessage(null)
                        setEditing(p)
                      }}
                    >
                      Edit
                    </Button>
                  </div>
                ),
              },
            ]}
            data={patients}
            getRowKey={(p) => p.patient_id}
            caption="Patient search results"
          />
        </div>
      )}

      <EditPatientDialog
        patient={editing}
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
        role={user?.role}
        onSaved={() =>
          setSavedMessage('Patient record updated.')
        }
      />

      <NewVisitDialog
        patient={newVisitFor}
        open={newVisitFor !== null}
        onOpenChange={(open) => {
          if (!open) setNewVisitFor(null)
        }}
        onCreated={(visitId) =>
          setSavedMessage(`Visit ${visitId} registered.`)
        }
      />

      <PatientVisitHistoryDialog
        patient={historyFor}
        open={historyFor !== null}
        onOpenChange={(open) => {
          if (!open) setHistoryFor(null)
        }}
        role={user?.role}
      />
    </div>
  )
}
