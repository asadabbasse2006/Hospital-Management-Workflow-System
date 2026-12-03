import { useMutation, useQueryClient } from '@tanstack/react-query'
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
import { Input } from '@/components/ui/input'
import { ApiError } from '@/services/api-client'
import {
  updatePatient,
  type PatientRead,
  type PatientUpdateRequest,
} from './patient-service'

interface EditForm {
  patient_name: string
  father_or_husband_name: string
  location: string
  phone: string
  date_of_birth: string
  gender: string
  address: string
}

type FieldErrors = Partial<Record<keyof EditForm, string>>

function toForm(p: PatientRead): EditForm {
  return {
    patient_name: p.patient_name,
    father_or_husband_name: p.father_or_husband_name ?? '',
    location: p.location ?? '',
    phone: p.phone ?? '',
    date_of_birth: p.date_of_birth ?? '',
    gender: p.gender ?? '',
    address: p.address ?? '',
  }
}

const LIMITS: Record<keyof EditForm, number | null> = {
  patient_name: 150,
  father_or_husband_name: 150,
  location: 255,
  phone: 20,
  date_of_birth: null,
  gender: 30,
  address: 500,
}

function validate(form: EditForm, canEditPhone: boolean): FieldErrors {
  const errors: FieldErrors = {}
  const name = form.patient_name.trim()
  if (!name) errors.patient_name = 'Patient name cannot be empty.'
  else if (name.length > 150) errors.patient_name = 'Max 150 characters.'

  for (const key of ['father_or_husband_name', 'location', 'gender', 'address'] as const) {
    const max = LIMITS[key]
    if (max && form[key].trim().length > max) {
      errors[key] = `Max ${max} characters.`
    }
  }

  if (canEditPhone && form.phone.trim()) {
    const digits = form.phone.replace(/\D/g, '')
    // Backend normalizes to +<7-15 digits>; mirror the digit-count rule.
    if (!(digits.length >= 7 && digits.length <= 15)) {
      errors.phone = 'Phone must contain 7–15 digits.'
    }
  }
  return errors
}

/**
 * Build the PATCH payload containing ONLY changed fields (backend
 * exclude_unset semantics): untouched keys are omitted, cleared fields
 * become explicit null. Phone is never sent for roles that may not edit it.
 */
function buildPayload(
  original: PatientRead,
  form: EditForm,
  canEditPhone: boolean,
): PatientUpdateRequest {
  const before = toForm(original)
  const payload: PatientUpdateRequest = {}

  const text = (key: keyof EditForm) => form[key].trim()
  const was = (key: keyof EditForm) => before[key].trim()

  if (text('patient_name') !== was('patient_name')) {
    payload.patient_name = text('patient_name')
  }
  for (const key of [
    'father_or_husband_name',
    'location',
    'gender',
    'address',
  ] as const) {
    if (text(key) !== was(key)) {
      payload[key] = text(key) || null
    }
  }
  if (form.date_of_birth !== before.date_of_birth) {
    payload.date_of_birth = form.date_of_birth || null
  }
  if (canEditPhone && text('phone') !== was('phone')) {
    payload.phone = text('phone') || null
  }
  return payload
}

function fieldErrorsFrom422(error: ApiError): FieldErrors {
  const out: FieldErrors = {}
  // ApiError.detail is the response body; FastAPI wraps the list in `detail`.
  const body = error.detail as { detail?: unknown } | unknown[] | undefined
  const detail = Array.isArray(body) ? body : body?.detail
  if (Array.isArray(detail)) {
    for (const item of detail) {
      const loc = Array.isArray(item?.loc) ? item.loc : []
      const field = loc[loc.length - 1]
      if (field && field in LIMITS && !out[field as keyof EditForm]) {
        out[field as keyof EditForm] =
          typeof item?.msg === 'string' ? item.msg : 'Invalid value.'
      }
    }
  }
  return out
}

export interface EditPatientDialogProps {
  patient: PatientRead | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 'Admin' | 'Receptionist' | 'Doctor' — controls phone editability. */
  role: string | undefined
  onSaved: () => void
}

/**
 * Edit dialog for a directory row. Populated entirely from the search
 * result — no patient-by-ID request exists. CNIC is shown read-only
 * (immutable server-side); phone editing is Admin/Receptionist only.
 */
export function EditPatientDialog({
  patient,
  open,
  onOpenChange,
  role,
  onSaved,
}: EditPatientDialogProps) {
  const queryClient = useQueryClient()
  const canEditPhone = role === 'Admin' || role === 'Receptionist'
  const [form, setForm] = useState<EditForm | null>(null)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [denied, setDenied] = useState(false)

  // Reset form state whenever a different patient is opened.
  const [prevPatient, setPrevPatient] = useState<PatientRead | null>(null)
  if (patient && patient !== prevPatient) {
    setPrevPatient(patient)
    setForm(toForm(patient))
    setErrors({})
    setFormError(null)
    setDenied(false)
  }

  const mutation = useMutation({
    mutationFn: (payload: PatientUpdateRequest) =>
      updatePatient(patient!.patient_id, payload),
    retry: 0,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['patients'] })
      onSaved()
      onOpenChange(false)
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 422) {
        setErrors(fieldErrorsFrom422(error))
        return
      }
      if (error instanceof ApiError && error.status === 403) {
        setDenied(true)
        return
      }
      if (error instanceof ApiError && error.status === 409) {
        setFormError('The updated details conflict with an existing record. Check the phone number and try again.')
        return
      }
      if (error instanceof ApiError && error.status === 0) {
        setFormError('Unable to reach the server. Check your connection and try again.')
        return
      }
      // 404 (unknown or out-of-scope for Doctor) — neutral message, no
      // existence/ownership hints.
      setFormError(
        error instanceof ApiError && error.status === 404
          ? 'This patient record could not be updated.'
          : 'Update failed. Please try again.',
      )
    },
  })

  const current = form ?? (patient ? toForm(patient) : null)

  function set<K extends keyof EditForm>(key: K, value: string) {
    setForm((f) => (f ? { ...f, [key]: value } : f))
    setErrors((e) => ({ ...e, [key]: undefined }))
    setFormError(null)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!patient || !current || mutation.isPending) return
    const fieldErrors = validate(current, canEditPhone)
    setErrors(fieldErrors)
    setFormError(null)
    if (Object.keys(fieldErrors).length > 0) return

    const payload = buildPayload(patient, current, canEditPhone)
    if (Object.keys(payload).length === 0) {
      onOpenChange(false)
      return
    }
    mutation.mutate(payload)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit patient</DialogTitle>
          <DialogDescription>
            {patient
              ? `${patient.patient_name} · ${patient.patient_id}`
              : 'Update patient details.'}
          </DialogDescription>
        </DialogHeader>

        {denied ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="text-sm text-muted-foreground">
              You do not have permission to edit this patient record.
            </p>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <FormField label="CNIC" htmlFor="edit-cnic">
              <Input
                id="edit-cnic"
                value={patient?.cnic ?? ''}
                readOnly
                disabled
                aria-readonly="true"
              />
            </FormField>
            <FormField
              label="Patient name"
              htmlFor="edit-name"
              required
              error={errors.patient_name}
            >
              <Input
                id="edit-name"
                value={current?.patient_name ?? ''}
                onChange={(e) => set('patient_name', e.target.value)}
                maxLength={150}
                disabled={mutation.isPending}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Father / husband name"
                htmlFor="edit-father"
                error={errors.father_or_husband_name}
              >
                <Input
                  id="edit-father"
                  value={current?.father_or_husband_name ?? ''}
                  onChange={(e) => set('father_or_husband_name', e.target.value)}
                  maxLength={150}
                  disabled={mutation.isPending}
                />
              </FormField>
              <FormField label="Gender" htmlFor="edit-gender" error={errors.gender}>
                <Input
                  id="edit-gender"
                  value={current?.gender ?? ''}
                  onChange={(e) => set('gender', e.target.value)}
                  maxLength={30}
                  disabled={mutation.isPending}
                />
              </FormField>
              <FormField label="Location" htmlFor="edit-location" error={errors.location}>
                <Input
                  id="edit-location"
                  value={current?.location ?? ''}
                  onChange={(e) => set('location', e.target.value)}
                  maxLength={255}
                  disabled={mutation.isPending}
                />
              </FormField>
              {canEditPhone ? (
                <FormField label="Phone" htmlFor="edit-phone" error={errors.phone}>
                  <Input
                    id="edit-phone"
                    value={current?.phone ?? ''}
                    onChange={(e) => set('phone', e.target.value)}
                    maxLength={20}
                    disabled={mutation.isPending}
                  />
                </FormField>
              ) : (
                <FormField label="Phone" htmlFor="edit-phone-readonly">
                  <Input
                    id="edit-phone-readonly"
                    value={patient?.phone ?? ''}
                    readOnly
                    disabled
                    aria-readonly="true"
                  />
                </FormField>
              )}
              <FormField label="Date of birth" htmlFor="edit-dob">
                <Input
                  id="edit-dob"
                  type="date"
                  value={current?.date_of_birth ?? ''}
                  onChange={(e) => set('date_of_birth', e.target.value)}
                  disabled={mutation.isPending}
                />
              </FormField>
            </div>
            <FormField label="Address" htmlFor="edit-address" error={errors.address}>
              <Input
                id="edit-address"
                value={current?.address ?? ''}
                onChange={(e) => set('address', e.target.value)}
                maxLength={500}
                disabled={mutation.isPending}
              />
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
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending && (
                  <LoaderCircle className="animate-spin" aria-hidden />
                )}
                {mutation.isPending ? 'Saving…' : 'Save changes'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
