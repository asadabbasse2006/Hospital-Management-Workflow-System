import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, apiClient } from '@/services/api-client'
import { ensureCsrfToken } from '@/services/csrf'
import { createReturnVisit, getPatientVisitHistory, getVisitQueue, listActiveDoctors, registerPatientWithVisit, searchPatients, updatePatient, updateVisitStatus } from './patient-service'

vi.mock('@/services/api-client', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/services/api-client')>()
  return { ...actual, apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }
})

vi.mock('@/services/csrf', () => ({
  setCsrfToken: vi.fn(),
  clearCsrfToken: vi.fn(),
  ensureCsrfToken: vi.fn(),
}))

const mockedGet = vi.mocked(apiClient.get)
const mockedPost = vi.mocked(apiClient.post)
const mockedPatch = vi.mocked(apiClient.patch)
const mockedEnsureCsrf = vi.mocked(ensureCsrfToken)

const PATIENT = {
  id: 1,
  patient_id: 'PAT-000001',
  patient_name: 'Ayesha Khan',
  cnic: '3520212345671',
  father_or_husband_name: 'Muhammad Khan',
  location: 'Lahore',
  phone: '+923001234567',
  date_of_birth: '1990-05-14',
  gender: 'Female',
  address: null,
  created_at: '2026-01-01T00:00:00Z',
}

const VISIT = {
  id: 1,
  visit_id: 'VIS-2026-00001',
  doctor_id: 7,
  status: 'Receptionist',
  priority: 'Normal',
  created_at: '2026-01-01T00:00:00Z',
  closed_at: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedEnsureCsrf.mockResolvedValue('csrf-token')
})

describe('searchPatients', () => {
  it('GETs /patients/search with the query param', async () => {
    mockedGet.mockResolvedValue({ data: [PATIENT] } as never)

    const result = await searchPatients('PAT-000001')

    expect(mockedGet).toHaveBeenCalledWith('/patients/search', {
      params: { query: 'PAT-000001' },
    })
    expect(result).toEqual([PATIENT])
  })

  it('encodes special characters in the query', async () => {
    mockedGet.mockResolvedValue({ data: [] } as never)
    await searchPatients('0300 123 4567')
    // axios params serializer handles encoding; assert the raw value passed
    expect(mockedGet).toHaveBeenCalledWith('/patients/search', {
      params: { query: '0300 123 4567' },
    })
  })

  it('returns an empty array for no matches (not an error)', async () => {
    mockedGet.mockResolvedValue({ data: [] } as never)
    await expect(searchPatients('nobody')).resolves.toEqual([])
  })

  it('propagates ApiError for 403/5xx failures', async () => {
    mockedGet.mockRejectedValue(new ApiError(403, 'forbidden'))
    await expect(searchPatients('x')).rejects.toMatchObject({ status: 403 })
  })
})

describe('registerPatientWithVisit', () => {
  const payload = {
    patient_name: 'Ayesha Khan',
    cnic: '3520212345671',
    phone: '+923001234567',
    doctor_id: 11,
    priority: 'Normal' as const,
  }

  it('ensures CSRF then POSTs the exact payload', async () => {
    mockedPost.mockResolvedValue({
      data: { patient: PATIENT, visit: { id: 1, visit_id: 'VIS-2026-00001', doctor_id: 11, status: 'Receptionist', priority: 'Normal', created_at: '', closed_at: null } },
    } as never)

    const result = await registerPatientWithVisit(payload)

    expect(mockedEnsureCsrf).toHaveBeenCalledTimes(1)
    expect(mockedPost).toHaveBeenCalledWith('/patients/register-with-visit', payload)
    expect(result.patient.patient_id).toBe('PAT-000001')
    expect(result.visit.visit_id).toBe('VIS-2026-00001')
  })

  it('does not POST when CSRF init fails', async () => {
    mockedEnsureCsrf.mockRejectedValue(new ApiError(401, 'expired'))
    await expect(registerPatientWithVisit(payload)).rejects.toMatchObject({ status: 401 })
    expect(mockedPost).not.toHaveBeenCalled()
  })

  it('propagates 409 duplicate errors', async () => {
    mockedPost.mockRejectedValue(new ApiError(409, 'duplicate'))
    await expect(registerPatientWithVisit(payload)).rejects.toMatchObject({ status: 409 })
  })
})

describe('listActiveDoctors', () => {
  it('GETs /doctors filtered to active with limit 100', async () => {
    mockedGet.mockResolvedValue({ data: [] } as never)
    await listActiveDoctors()
    expect(mockedGet).toHaveBeenCalledWith('/doctors', {
      params: { is_active: true, limit: 100 },
    })
  })
})

/* ------------------------------------------------------------------ */
/* updatePatient — PATCH /patients/{business_id}                       */
/* ------------------------------------------------------------------ */

describe('updatePatient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('PATCHes the business id and returns PatientRead', async () => {
    mockedPatch.mockResolvedValue({ data: PATIENT })

    const result = await updatePatient('PAT-000001', { patient_name: 'New Name' })

    expect(mockedPatch).toHaveBeenCalledWith('/patients/PAT-000001', {
      patient_name: 'New Name',
    })
    expect(result.patient_id).toBe('PAT-000001')
  })

  it('URL-encodes the patient id', async () => {
    mockedPatch.mockResolvedValue({ data: PATIENT })
    await updatePatient('PAT 001/2', { gender: null })
    expect(mockedPatch).toHaveBeenCalledWith('/patients/PAT%20001%2F2', { gender: null })
  })

  it('preserves omitted-versus-null payload semantics (empty object = no-op)', async () => {
    mockedPatch.mockResolvedValue({ data: PATIENT })
    await updatePatient('PAT-000001', {})
    expect(mockedPatch).toHaveBeenCalledWith('/patients/PAT-000001', {})
  })

  it('propagates ApiError (409/422/404) unchanged', async () => {
    const error = new ApiError(422, 'Validation failed', [])
    mockedPatch.mockRejectedValue(error)
    await expect(
      updatePatient('PAT-000001', { patient_name: '' }),
    ).rejects.toBe(error)
  })
})

/* ------------------------------------------------------------------ */
/* createReturnVisit — POST /patients/{id}/visits                      */
/* ------------------------------------------------------------------ */

describe('createReturnVisit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('POSTs to the patient visits endpoint with the exact payload', async () => {
    mockedEnsureCsrf.mockResolvedValue('csrf-token')
    mockedPost.mockResolvedValue({
      data: { patient: PATIENT, visit: VISIT },
    })

    const result = await createReturnVisit('PAT-000001', {
      doctor_id: 7,
      priority: 'Emergency',
    })

    expect(mockedEnsureCsrf).toHaveBeenCalled()
    expect(mockedPost).toHaveBeenCalledWith('/patients/PAT-000001/visits', {
      doctor_id: 7,
      priority: 'Emergency',
    })
    expect(result.visit.visit_id).toBe('VIS-2026-00001')
  })

  it('URL-encodes the patient business id', async () => {
    mockedPost.mockResolvedValue({ data: { patient: PATIENT, visit: VISIT } })
    await createReturnVisit('PAT 001/2', { doctor_id: 7 })
    expect(mockedPost).toHaveBeenCalledWith('/patients/PAT%20001%2F2/visits', {
      doctor_id: 7,
    })
  })

  it('propagates ApiError unchanged', async () => {
    const error = new ApiError(403, 'Forbidden', { detail: 'x' })
    mockedPost.mockRejectedValue(error)
    await expect(
      createReturnVisit('PAT-000001', { doctor_id: 7 }),
    ).rejects.toBe(error)
  })
})

/* ------------------------------------------------------------------ */
/* getVisitQueue — GET /patients/visits/queue                          */
/* ------------------------------------------------------------------ */

describe('getVisitQueue', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('GETs the queue endpoint with no params and no CSRF', async () => {
    const rows = [
      {
        id: 1,
        visit_id: 'VIS-2026-00001',
        patient_business_id: 'PAT-000001',
        patient_name: 'Ayesha Khan',
        doctor_id: 7,
        status: 'With Doctor',
        priority: 'Emergency',
        created_at: '2026-01-01T00:00:00Z',
      },
    ]
    mockedGet.mockResolvedValue({ data: rows } as never)

    const result = await getVisitQueue()

    expect(mockedGet).toHaveBeenCalledWith('/patients/visits/queue')
    expect(mockedGet).toHaveBeenCalledTimes(1)
    expect(mockedEnsureCsrf).not.toHaveBeenCalled()
    expect(result).toEqual(rows)
  })

  it('propagates ApiError (403/5xx) unchanged', async () => {
    mockedGet.mockRejectedValue(new ApiError(403, 'no queue access'))
    await expect(getVisitQueue()).rejects.toMatchObject({ status: 403 })
  })
})

describe('getPatientVisitHistory', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('GETs the patient visits endpoint with limit/offset and no CSRF', async () => {
    const page = {
      items: [
        {
          visit_id: 'VIS-2026-00001',
          status: 'Completed',
          priority: 'Normal',
          doctor_id: 7,
          doctor_name: 'Dr. Sara Ahmed',
          created_at: '2026-01-01T10:00:00',
          closed_at: '2026-01-01T11:00:00',
        },
      ],
      total: 1,
      limit: 20,
      offset: 0,
    }
    mockedGet.mockResolvedValue({ data: page } as never)

    const result = await getPatientVisitHistory('PAT-000001')

    expect(mockedGet).toHaveBeenCalledWith('/patients/PAT-000001/visits', {
      params: { limit: 20, offset: 0 },
    })
    expect(mockedEnsureCsrf).not.toHaveBeenCalled()
    expect(result).toEqual(page)
  })

  it('URL-encodes the patient business id and forwards paging args', async () => {
    mockedGet.mockResolvedValue({ data: { items: [], total: 0, limit: 20, offset: 40 } } as never)
    await getPatientVisitHistory('PAT 001/2', 20, 40)
    expect(mockedGet).toHaveBeenCalledWith('/patients/PAT%20001%2F2/visits', {
      params: { limit: 20, offset: 40 },
    })
  })

  it('propagates ApiError (403/404/5xx) unchanged', async () => {
    mockedGet.mockRejectedValue(new ApiError(403, 'denied'))
    await expect(getPatientVisitHistory('PAT-000001')).rejects.toMatchObject({ status: 403 })
    mockedGet.mockRejectedValue(new ApiError(404, 'gone'))
    await expect(getPatientVisitHistory('PAT-000001')).rejects.toMatchObject({ status: 404 })
  })
})

describe('updateVisitStatus', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('PATCHes the status endpoint with CSRF and exact payload', async () => {
    mockedEnsureCsrf.mockResolvedValue('csrf-token')
    mockedPatch.mockResolvedValue({ data: { ...VISIT, status: 'Lab Tests' } } as never)
    const result = await updateVisitStatus('VIS-2026-00001', { status: 'Lab Tests' })
    expect(mockedEnsureCsrf).toHaveBeenCalled()
    expect(mockedPatch).toHaveBeenCalledWith('/patients/visits/VIS-2026-00001/status', {
      status: 'Lab Tests',
    })
    expect(result.status).toBe('Lab Tests')
  })

  it('URL-encodes the visit id and propagates errors', async () => {
    mockedPatch.mockResolvedValue({ data: VISIT } as never)
    await updateVisitStatus('VIS 001/2', { status: 'Completed', reason: 'done' })
    expect(mockedPatch).toHaveBeenCalledWith('/patients/visits/VIS%20001%2F2/status', {
      status: 'Completed',
      reason: 'done',
    })
    mockedPatch.mockRejectedValue(new ApiError(403, 'no'))
    await expect(updateVisitStatus('V', { status: 'Printing' })).rejects.toMatchObject({ status: 403 })
  })
})
