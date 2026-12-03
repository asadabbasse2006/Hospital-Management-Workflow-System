import { apiClient } from '@/services/api-client'
import { ensureCsrfToken } from '@/services/csrf'

/**
 * Typed client for the patient module's only read endpoint —
 * GET /api/v1/patients/search?query= (contract:
 * docs/patient-management-integration-contract.md §1–2).
 *
 * The backend is the only source of patient data: no list-all, no
 * patient-by-ID, no pagination params exist. Search matches patient_id,
 * CNIC (13 digits), or phone (≥7 digits) server-side and returns at most
 * 20 PatientRead records ordered by created_at DESC.
 */

/** Exact shape of app/modules/patients/schemas.py::PatientRead. */
export interface PatientRead {
  id: number
  /** Business id, e.g. "PAT-000123" — the public identifier. */
  patient_id: string
  patient_name: string
  cnic: string | null
  father_or_husband_name: string | null
  location: string | null
  phone: string | null
  /** ISO date string "YYYY-MM-DD" or null. */
  date_of_birth: string | null
  gender: string | null
  address: string | null
  created_at: string
}

/**
 * GET /patients/search?query=… — requires session + role
 * (Admin/Receptionist/Doctor; Doctors see only their own patients).
 * Empty results are an empty array, not an error. Do not send any other
 * query parameters — the backend supports none.
 */
export async function searchPatients(query: string): Promise<PatientRead[]> {
  const response = await apiClient.get<PatientRead[]>('/patients/search', {
    params: { query },
  })
  return response.data
}

/* ------------------------------------------------------------------ */
/* Registration — POST /patients/register-with-visit                   */
/* ------------------------------------------------------------------ */

/** Exact shape of schemas.py::RegisterPatientWithVisit. */
export interface RegisterPatientWithVisitRequest {
  patient_name: string
  cnic?: string | null
  father_or_husband_name?: string | null
  location?: string | null
  phone?: string | null
  /** ISO date "YYYY-MM-DD". */
  date_of_birth?: string | null
  gender?: string | null
  address?: string | null
  /** users.id of an active Doctor with a DoctorProfile — NOT the profile id. */
  doctor_id: number
  priority?: 'Normal' | 'Emergency'
}

/** Exact shape of schemas.py::VisitRead. */
export interface VisitRead {
  id: number
  visit_id: string
  doctor_id: number
  status: string
  priority: string
  created_at: string
  closed_at: string | null
}

/** Exact shape of schemas.py::PatientVisitResponse. */
export interface PatientVisitResponse {
  patient: PatientRead
  visit: VisitRead
}

/**
 * POST /patients/register-with-visit — creates patient + first visit in one
 * transaction (Receptionist/Admin + CSRF). The CSRF token may be absent
 * after a page refresh, so it is ensured first. Never retry this mutation —
 * it creates records. Business IDs are assigned server-side.
 */
export async function registerPatientWithVisit(
  data: RegisterPatientWithVisitRequest,
): Promise<PatientVisitResponse> {
  await ensureCsrfToken()
  const response = await apiClient.post<PatientVisitResponse>(
    '/patients/register-with-visit',
    data,
  )
  return response.data
}

/* ------------------------------------------------------------------ */
/* Return visit — POST /patients/{patient_id}/visits                   */
/* ------------------------------------------------------------------ */

/** Exact shape of schemas.py::CreateVisitRequest (extra="forbid"). */
export interface CreateVisitRequest {
  /** users.id of an active Doctor with a DoctorProfile. */
  doctor_id: number
  /** "Normal" (default) or "Emergency". */
  priority?: 'Normal' | 'Emergency'
}

/**
 * POST /patients/{patient_business_id}/visits — creates a return visit for
 * an existing patient (Receptionist/Admin + CSRF, 201). Never creates or
 * modifies a patient record. Never retry — it creates a visit.
 */
export async function createReturnVisit(
  patientBusinessId: string,
  data: CreateVisitRequest,
): Promise<PatientVisitResponse> {
  await ensureCsrfToken()
  const response = await apiClient.post<PatientVisitResponse>(
    `/patients/${encodeURIComponent(patientBusinessId)}/visits`,
    data,
  )
  return response.data
}

/* ------------------------------------------------------------------ */
/* Update — PATCH /patients/{patient_id}                               */
/* ------------------------------------------------------------------ */

/**
 * Exact shape of schemas.py::PatientUpdateRequest. Every field optional;
 * CNIC is deliberately absent (immutable). Backend uses exclude_unset —
 * omitted keys are untouched, explicit null clears a field.
 */
export interface PatientUpdateRequest {
  patient_name?: string | null
  father_or_husband_name?: string | null
  location?: string | null
  phone?: string | null
  /** ISO date "YYYY-MM-DD" or null to clear. */
  date_of_birth?: string | null
  gender?: string | null
  address?: string | null
}

/**
 * PATCH /patients/{patient_business_id} — Admin/Receptionist/Doctor + CSRF.
 * Field-level rules enforced server-side: `phone` is Admin/Receptionist
 * only (403 for Doctor), Doctor updates are scoped to own visits (404).
 * Callers must only include keys that actually changed — the backend
 * distinguishes omitted (untouched) from null (cleared).
 */
export async function updatePatient(
  patientBusinessId: string,
  data: PatientUpdateRequest,
): Promise<PatientRead> {
  await ensureCsrfToken()
  const response = await apiClient.patch<PatientRead>(
    `/patients/${encodeURIComponent(patientBusinessId)}`,
    data,
  )
  return response.data
}

/* ------------------------------------------------------------------ */
/* Visit queue — GET /patients/visits/queue (read-only)                */
/* ------------------------------------------------------------------ */

/** Exact shape of schemas.py::VisitQueueRead. */
export interface VisitQueueRead {
  id: number
  visit_id: string
  patient_business_id: string
  patient_name: string
  /** users.id of the assigned doctor — no doctor name is returned. */
  doctor_id: number
  status: string
  priority: string
  created_at: string
}

/**
 * GET /patients/visits/queue — open visits relevant to the caller.
 * Backend controls role→status filtering (Admin=all stages, Receptionist=
 * Receptionist/Visits, Doctor=With Doctor + own visits only, Lab
 * Assistant/Pathologist=Lab Tests, Pharmacy Assistant=Pharmacy, Printing
 * Assistant=Printing; unmapped roles get 403) and ordering (Emergency
 * first, then created_at ASC). No query parameters exist; GET needs no
 * CSRF. Preserve returned order — do not re-sort.
 */
export async function getVisitQueue(): Promise<VisitQueueRead[]> {
  const response = await apiClient.get<VisitQueueRead[]>('/patients/visits/queue')
  return response.data
}

/**
 * Exact shape of schemas.py::VisitStatusTransitionRequest (extra="forbid").
 * `status` is the DESTINATION status — the backend Literal allows only the
 * five forward targets; "Receptionist"/"Visits" can never be targets.
 */
export interface VisitStatusTransitionRequest {
  status: 'With Doctor' | 'Lab Tests' | 'Pharmacy' | 'Printing' | 'Completed'
  reason?: string | null
}

/**
 * PATCH /patients/visits/{visit_business_id}/status — CSRF required.
 * Authorization is the backend transition matrix (workflow.py): role AND
 * current status must match; invalid → 403, unknown/out-of-scope visit →
 * 404. Never retry — it mutates workflow state. Returns VisitRead.
 */
export async function updateVisitStatus(
  visitBusinessId: string,
  data: VisitStatusTransitionRequest,
): Promise<VisitRead> {
  await ensureCsrfToken()
  const response = await apiClient.patch<VisitRead>(
    `/patients/visits/${encodeURIComponent(visitBusinessId)}/status`,
    data,
  )
  return response.data
}

/* ------------------------------------------------------------------ */
/* Visit history — GET /patients/{patient_id}/visits (Batch 9)         */
/* ------------------------------------------------------------------ */

/** Exact shape of schemas.py::PatientVisitHistoryItem. */
export interface PatientVisitHistoryItem {
  visit_id: string
  status: string
  priority: string
  doctor_id: number
  doctor_name: string
  created_at: string
  /** ISO datetime or null — set when the visit reached Completed. */
  closed_at: string | null
}

/** Exact shape of schemas.py::PatientVisitHistoryPage. */
export interface PatientVisitHistoryPage {
  items: PatientVisitHistoryItem[]
  /** Visits visible to THIS user (Doctor sees own only). */
  total: number
  limit: number
  offset: number
}

export const VISIT_HISTORY_PAGE_SIZE = 20

/**
 * GET /patients/{patient_business_id}/visits?limit&offset — paginated
 * history, newest first. Roles: Admin/Receptionist see all of the
 * patient's visits; Doctor sees only own (total is scoped); department
 * roles get 403. Read-only GET — no CSRF, default retry policy.
 */
export async function getPatientVisitHistory(
  patientBusinessId: string,
  limit = VISIT_HISTORY_PAGE_SIZE,
  offset = 0,
): Promise<PatientVisitHistoryPage> {
  const response = await apiClient.get<PatientVisitHistoryPage>(
    `/patients/${encodeURIComponent(patientBusinessId)}/visits`,
    { params: { limit, offset } },
  )
  return response.data
}

/* ------------------------------------------------------------------ */
/* Doctor lookup — GET /doctors (Admin/Receptionist)                   */
/* ------------------------------------------------------------------ */

/** Subset of app/modules/doctors/schemas.py::DoctorRead needed by forms. */
export interface DoctorOption {
  /** users.id — the value registration's doctor_id expects. */
  user_id: number
  full_name: string
  username: string
  department: string | null
  is_active: boolean
}

/**
 * GET /doctors?is_active=true&limit=100 — eligible doctors for visit
 * assignment. Returns only active doctor profiles; the backend re-validates
 * on submit anyway (422 for invalid doctor_id).
 */
export async function listActiveDoctors(): Promise<DoctorOption[]> {
  const response = await apiClient.get<DoctorOption[]>('/doctors', {
    params: { is_active: true, limit: 100 },
  })
  return response.data
}
