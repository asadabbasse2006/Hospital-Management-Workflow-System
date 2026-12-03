import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, LoaderCircle } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { FormField } from '@/components/common/form-field'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/services/api-client'
import {
  listActiveDoctors,
  registerPatientWithVisit,
  type PatientVisitResponse,
  type RegisterPatientWithVisitRequest,
} from './patient-service'

const DOCTORS_KEY = ['doctors', 'active'] as const

const selectClass =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30'

interface FormState {
  patient_name: string
  cnic: string
  father_or_husband_name: string
  location: string
  phone: string
  date_of_birth: string
  gender: string
  address: string
  doctor_id: string
  priority: 'Normal' | 'Emergency'
}

const EMPTY_FORM: FormState = {
  patient_name: '',
  cnic: '',
  father_or_husband_name: '',
  location: '',
  phone: '',
  date_of_birth: '',
  gender: '',
  address: '',
  doctor_id: '',
  priority: 'Normal',
}

type FieldErrors = Partial<Record<keyof FormState, string>>

/** Client checks mirror the verified backend constraints (contract §2). */
function validate(form: FormState): FieldErrors {
  const errors: FieldErrors = {}
  const name = form.patient_name.trim()
  if (!name) errors.patient_name = 'Patient name is required.'
  else if (name.length > 150) errors.patient_name = 'Max 150 characters.'

  const cnicDigits = form.cnic.replace(/\D/g, '')
  if (form.cnic.trim() && cnicDigits.length !== 13) {
    errors.cnic = 'CNIC must contain exactly 13 digits.'
  }

  const phoneDigits = form.phone.replace(/\D/g, '')
  if (form.phone.trim() && !(phoneDigits.length >= 7 && phoneDigits.length <= 15)) {
    errors.phone = 'Phone must contain 7–15 digits.'
  }

  if (!form.cnic.trim() && !form.phone.trim()) {
    errors.cnic = 'CNIC or phone number is required.'
  }

  if (form.father_or_husband_name.trim().length > 150)
    errors.father_or_husband_name = 'Max 150 characters.'
  if (form.location.trim().length > 150)
    errors.location = 'Max 150 characters.'
  if (form.gender.trim().length > 30)
    errors.gender = 'Max 30 characters.'
  if (!form.doctor_id) errors.doctor_id = 'Select a doctor.'
  return errors
}

/** Map FastAPI 422 detail[] loc entries onto form fields. */
function fieldErrorsFrom422(error: ApiError): FieldErrors {
  const out: FieldErrors = {}
  const detail = error.detail
  if (Array.isArray(detail)) {
    for (const item of detail) {
      const loc = Array.isArray(item?.loc) ? item.loc : []
      const field = loc[loc.length - 1]
      const msg = typeof item?.msg === 'string' ? item.msg : 'Invalid value.'
      if (field && field in EMPTY_FORM && !out[field as keyof FormState]) {
        out[field as keyof FormState] = msg
      }
    }
  }
  return out
}

function describeSubmitError(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Registration failed. Please try again.'
  if (error.status === 409) {
    return 'A patient with this CNIC or phone number already exists. Search the directory for the existing patient.'
  }
  if (error.status === 403) return null // rendered as access-denied panel
  if (error.status === 0) return 'Unable to reach the server. Check your connection and try again.'
  return null // 422 field errors handled separately; others → generic below
}

function SuccessPanel({ result }: { result: PatientVisitResponse }) {
  return (
    <Card className="mx-auto w-full max-w-lg">
      <CardHeader className="items-center text-center">
        <CheckCircle2 className="size-10 text-success" aria-hidden />
        <CardTitle>Patient registered</CardTitle>
        <CardDescription>
          The patient and their initial visit were created together.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3 rounded-md border border-border bg-muted/40 p-4 text-sm">
          <div>
            <dt className="text-muted-foreground">Patient ID</dt>
            <dd className="font-mono font-medium">{result.patient.patient_id}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Visit ID</dt>
            <dd className="font-mono font-medium">{result.visit.visit_id}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Patient</dt>
            <dd>{result.patient.patient_name}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Visit status</dt>
            <dd>{result.visit.status}</dd>
          </div>
        </dl>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button asChild className="flex-1">
            <Link to="/patients">Back to directory</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

/**
 * Register a new patient together with their first visit — one atomic
 * backend operation (POST /patients/register-with-visit). Receptionist and
 * Admin only; the route is additionally gated by RequireModuleAccess.
 */
export function RegisterPatientPage() {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [denied, setDenied] = useState(false)
  const [result, setResult] = useState<PatientVisitResponse | null>(null)

  const doctorsQuery = useQuery({
    queryKey: DOCTORS_KEY,
    queryFn: listActiveDoctors,
    staleTime: 60_000,
  })

  const mutation = useMutation({
    mutationFn: registerPatientWithVisit,
    retry: 0, // creates records — never auto-retry
    onSuccess: (data) => {
      // Patient search results are now stale.
      void queryClient.invalidateQueries({ queryKey: ['patients'] })
      setResult(data)
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 422) {
        const mapped = fieldErrorsFrom422(error)
        setErrors(mapped)
        // Model-level errors (e.g. "CNIC or phone number is required.")
        // have no field loc — surface them at form level.
        const detail = error.detail
        if (Array.isArray(detail)) {
          const unmapped = detail.filter((item) => {
            const loc = Array.isArray(item?.loc) ? item.loc : []
            const f = loc[loc.length - 1]
            return !(f && f in EMPTY_FORM)
          })
          if (unmapped.length > 0) {
            setFormError(
              unmapped
                .map((i) => (typeof i?.msg === 'string' ? i.msg : 'Invalid value.'))
                .join(' '),
            )
          }
        }
        return
      }
      if (error instanceof ApiError && error.status === 403) {
        setDenied(true)
        return
      }
      setFormError(describeSubmitError(error) ?? 'Registration failed. Please try again.')
    },
  })

  const doctors = doctorsQuery.data ?? []

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
    setFormError(null)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mutation.isPending) return
    const fieldErrors = validate(form)
    setErrors(fieldErrors)
    setFormError(null)
    if (Object.keys(fieldErrors).length > 0) return

    const payload: RegisterPatientWithVisitRequest = {
      patient_name: form.patient_name.trim(),
      doctor_id: Number(form.doctor_id),
      priority: form.priority,
    }
    const optional = {
      cnic: form.cnic.trim() || null,
      father_or_husband_name: form.father_or_husband_name.trim() || null,
      location: form.location.trim() || null,
      phone: form.phone.trim() || null,
      date_of_birth: form.date_of_birth || null,
      gender: form.gender.trim() || null,
      address: form.address.trim() || null,
    }
    Object.assign(payload, optional)
    mutation.mutate(payload)
  }

  function resetForm() {
    setForm(EMPTY_FORM)
    setErrors({})
    setFormError(null)
    setDenied(false)
    setResult(null)
  }

  if (result) return <SuccessPanel result={result} />

  if (denied) {
    return (
      <Card className="mx-auto w-full max-w-lg">
        <CardHeader className="items-center text-center">
          <CardTitle>Access denied</CardTitle>
          <CardDescription>
            Your role does not have permission to register patients.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link to="/patients">Back to directory</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Register patient</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Creates the patient record and their first visit together.
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Patient information</CardTitle>
            <CardDescription>
              CNIC or phone number is required — it identifies the patient.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Patient name"
              htmlFor="reg-name"
              required
              error={errors.patient_name}
              className="sm:col-span-2"
            >
              <Input
                id="reg-name"
                value={form.patient_name}
                onChange={(e) => set('patient_name', e.target.value)}
                maxLength={150}
                disabled={mutation.isPending}
              />
            </FormField>
            <FormField label="CNIC" htmlFor="reg-cnic" error={errors.cnic}>
              <Input
                id="reg-cnic"
                value={form.cnic}
                onChange={(e) => set('cnic', e.target.value)}
                placeholder="35200-1234567-1"
                maxLength={30}
                disabled={mutation.isPending}
              />
            </FormField>
            <FormField label="Phone" htmlFor="reg-phone" error={errors.phone}>
              <Input
                id="reg-phone"
                value={form.phone}
                onChange={(e) => set('phone', e.target.value)}
                placeholder="0300-1234567"
                maxLength={30}
                disabled={mutation.isPending}
              />
            </FormField>
            <FormField
              label="Father / husband name"
              htmlFor="reg-father"
              error={errors.father_or_husband_name}
            >
              <Input
                id="reg-father"
                value={form.father_or_husband_name}
                onChange={(e) => set('father_or_husband_name', e.target.value)}
                maxLength={150}
                disabled={mutation.isPending}
              />
            </FormField>
            <FormField label="Gender" htmlFor="reg-gender" error={errors.gender}>
              <Input
                id="reg-gender"
                value={form.gender}
                onChange={(e) => set('gender', e.target.value)}
                maxLength={30}
                disabled={mutation.isPending}
              />
            </FormField>
            <FormField label="Date of birth" htmlFor="reg-dob" error={errors.date_of_birth}>
              <Input
                id="reg-dob"
                type="date"
                value={form.date_of_birth}
                onChange={(e) => set('date_of_birth', e.target.value)}
                disabled={mutation.isPending}
              />
            </FormField>
            <FormField label="Location" htmlFor="reg-location" error={errors.location}>
              <Input
                id="reg-location"
                value={form.location}
                onChange={(e) => set('location', e.target.value)}
                maxLength={150}
                disabled={mutation.isPending}
              />
            </FormField>
            <FormField
              label="Address"
              htmlFor="reg-address"
              error={errors.address}
              className="sm:col-span-2"
            >
              <Input
                id="reg-address"
                value={form.address}
                onChange={(e) => set('address', e.target.value)}
                disabled={mutation.isPending}
              />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Initial visit</CardTitle>
            <CardDescription>
              Assign an active doctor and set the visit priority.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Doctor"
              htmlFor="reg-doctor"
              required
              error={errors.doctor_id}
            >
              <select
                id="reg-doctor"
                className={selectClass}
                value={form.doctor_id}
                onChange={(e) => set('doctor_id', e.target.value)}
                disabled={mutation.isPending || doctorsQuery.isPending}
                aria-invalid={!!errors.doctor_id}
              >
                <option value="">
                  {doctorsQuery.isPending
                    ? 'Loading doctors…'
                    : doctors.length === 0
                      ? 'No active doctors available'
                      : 'Select a doctor'}
                </option>
                {doctors.map((d) => (
                  <option key={d.user_id} value={d.user_id}>
                    {d.full_name}
                    {d.department ? ` — ${d.department}` : ''}
                  </option>
                ))}
              </select>
            </FormField>
            {doctorsQuery.isError && (
              <p className="text-sm text-destructive sm:col-span-2" role="alert">
                Could not load the doctor list.{' '}
                <button
                  type="button"
                  className="underline"
                  onClick={() => void doctorsQuery.refetch()}
                >
                  Retry
                </button>
              </p>
            )}
            {!doctorsQuery.isPending && !doctorsQuery.isError && doctors.length === 0 && (
              <p className="text-sm text-muted-foreground sm:col-span-2" role="status">
                No active doctors are available. Ask an administrator to
                configure a doctor profile before registering patients.
              </p>
            )}
            <FormField label="Priority" htmlFor="reg-priority">
              <select
                id="reg-priority"
                className={selectClass}
                value={form.priority}
                onChange={(e) =>
                  set('priority', e.target.value as 'Normal' | 'Emergency')
                }
                disabled={mutation.isPending}
              >
                <option value="Normal">Normal</option>
                <option value="Emergency">Emergency</option>
              </select>
            </FormField>
          </CardContent>
        </Card>

        {formError && (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        )}

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={mutation.isPending || doctors.length === 0}>
            {mutation.isPending && (
              <LoaderCircle className="animate-spin" aria-hidden />
            )}
            {mutation.isPending ? 'Registering…' : 'Register patient'}
          </Button>
          <Button type="button" variant="outline" onClick={resetForm} disabled={mutation.isPending}>
            Reset
          </Button>
        </div>
      </form>
    </div>
  )
}
