import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LoaderCircle } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FormField } from '@/components/common/form-field'
import { ApiError } from '@/services/api-client'
import {
  createReturnVisit,
  listActiveDoctors,
  type PatientRead,
} from './patient-service'

const selectClass =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30'

interface VisitForm {
  doctor_id: string
  priority: 'Normal' | 'Emergency'
}

export interface NewVisitDialogProps {
  patient: PatientRead | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Receives the backend-assigned visit_id on success. */
  onCreated: (visitId: string) => void
}

/**
 * Return-visit dialog for a directory row. POSTs only to
 * /patients/{id}/visits — never creates or modifies a patient record.
 * Populated from the search result; no patient-by-ID request exists.
 */
export function NewVisitDialog({
  patient,
  open,
  onOpenChange,
  onCreated,
}: NewVisitDialogProps) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<VisitForm>({
    doctor_id: '',
    priority: 'Normal',
  })
  const [errors, setErrors] = useState<Partial<Record<keyof VisitForm, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [denied, setDenied] = useState(false)

  const doctorsQuery = useQuery({
    queryKey: ['doctors', 'active'],
    queryFn: listActiveDoctors,
    enabled: open,
    staleTime: 60_000,
  })

  const mutation = useMutation({
    mutationFn: (data: { doctor_id: number; priority: 'Normal' | 'Emergency' }) =>
      createReturnVisit(patient!.patient_id, data),
    retry: 0,
    onSuccess: (result) => {
      onCreated(result.visit.visit_id)
      onOpenChange(false)
      void queryClient.invalidateQueries({ queryKey: ['patients'] })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 422) {
        const body = error.detail as { detail?: unknown } | unknown[] | undefined
        const detail = Array.isArray(body) ? body : body?.detail
        if (Array.isArray(detail)) {
          const fieldError = detail.find((item) => {
            const loc = Array.isArray(item?.loc) ? item.loc : []
            return loc[loc.length - 1] === 'doctor_id'
          })
          if (fieldError) {
            setErrors({ doctor_id: 'Selected doctor is not eligible.' })
            return
          }
        }
        setFormError('Some details are invalid. Please review and try again.')
        return
      }
      if (error instanceof ApiError && error.status === 403) {
        setDenied(true)
        return
      }
      if (error instanceof ApiError && error.status === 404) {
        // Neutral — covers unknown patient and any scope restriction.
        setFormError('This patient record could not be found for a new visit.')
        return
      }
      if (error instanceof ApiError && error.status === 0) {
        setFormError('Unable to reach the server. Check your connection and try again.')
        return
      }
      setFormError('Could not create the visit. Please try again.')
    },
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!patient || mutation.isPending) return
    const next: typeof errors = {}
    const doctorId = Number(form.doctor_id)
    if (!form.doctor_id || !Number.isInteger(doctorId) || doctorId <= 0) {
      next.doctor_id = 'Please select a doctor.'
    }
    setErrors(next)
    setFormError(null)
    if (Object.keys(next).length > 0) return
    mutation.mutate({ doctor_id: doctorId, priority: form.priority })
  }

  const doctors = Array.isArray(doctorsQuery.data) ? doctorsQuery.data : []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New visit</DialogTitle>
          <DialogDescription>
            {patient
              ? `${patient.patient_name} · ${patient.patient_id}`
              : 'Register a return visit for this patient.'}
          </DialogDescription>
        </DialogHeader>

        {denied ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="text-sm text-muted-foreground">
              You do not have permission to register visits.
            </p>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            {patient && (
              <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
                <p className="font-medium">{patient.patient_name}</p>
                <p className="text-muted-foreground">
                  {patient.patient_id}
                  {patient.phone ? ` · ${patient.phone}` : ''}
                </p>
              </div>
            )}

            <FormField
              label="Doctor"
              htmlFor="visit-doctor"
              required
              error={errors.doctor_id}
            >
              {doctorsQuery.isPending ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" aria-hidden />
                  Loading doctors…
                </p>
              ) : doctorsQuery.isError ? (
                <div className="flex items-center gap-3">
                  <p className="text-sm text-destructive">
                    Could not load the doctor list.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void doctorsQuery.refetch()}
                  >
                    Retry
                  </Button>
                </div>
              ) : doctors.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No active doctors are available. A visit cannot be registered
                  until a doctor is on duty.
                </p>
              ) : (
                <select
                  id="visit-doctor"
                  className={selectClass}
                  value={form.doctor_id}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, doctor_id: e.target.value }))
                    setErrors((er) => ({ ...er, doctor_id: undefined }))
                    setFormError(null)
                  }}
                  disabled={mutation.isPending}
                  aria-invalid={!!errors.doctor_id}
                  aria-required="true"
                >
                  <option value="">Select a doctor</option>
                  {doctors.map((d) => (
                    <option key={d.user_id} value={d.user_id}>
                      {d.full_name}
                      {d.department ? ` — ${d.department}` : ''}
                    </option>
                  ))}
                </select>
              )}
            </FormField>

            <FormField label="Priority" htmlFor="visit-priority">
              <select
                id="visit-priority"
                className={selectClass}
                value={form.priority}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    priority: e.target.value as 'Normal' | 'Emergency',
                  }))
                }
                disabled={mutation.isPending}
              >
                <option value="Normal">Normal</option>
                <option value="Emergency">Emergency</option>
              </select>
            </FormField>

            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  mutation.isPending ||
                  doctorsQuery.isPending ||
                  doctorsQuery.isError ||
                  doctors.length === 0
                }
              >
                {mutation.isPending && (
                  <LoaderCircle className="animate-spin" aria-hidden />
                )}
                {mutation.isPending ? 'Registering…' : 'Register visit'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
