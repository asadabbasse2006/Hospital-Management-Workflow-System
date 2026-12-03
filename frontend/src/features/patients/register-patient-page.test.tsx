import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/services/api-client'
import { RegisterPatientPage } from './register-patient-page'
import {
  listActiveDoctors,
  registerPatientWithVisit,
} from './patient-service'
import type { PatientVisitResponse } from './patient-service'

vi.mock('@/features/patients/patient-service', () => ({
  registerPatientWithVisit: vi.fn(),
  listActiveDoctors: vi.fn(),
}))

const mockedRegister = vi.mocked(registerPatientWithVisit)
const mockedDoctors = vi.mocked(listActiveDoctors)

const DOCTORS = [
  { user_id: 11, full_name: 'Dr. Sara Khan', username: 'dr.sara', department: 'Medicine', is_active: true },
  { user_id: 12, full_name: 'Dr. Ali Raza', username: 'dr.ali', department: null, is_active: true },
]

const RESULT: PatientVisitResponse = {
  patient: {
    id: 1,
    patient_id: 'PAT-000042',
    patient_name: 'Ayesha Khan',
    cnic: '3520212345671',
    father_or_husband_name: null,
    location: null,
    phone: '+923001234567',
    date_of_birth: null,
    gender: null,
    address: null,
    created_at: '2026-01-01T00:00:00Z',
  },
  visit: {
    id: 1,
    visit_id: 'VIS-2026-00007',
    doctor_id: 11,
    status: 'Receptionist',
    priority: 'Normal',
    created_at: '2026-01-01T00:00:00Z',
    closed_at: null,
  },
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RegisterPatientPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/patient name/i), 'Ayesha Khan')
  await user.type(screen.getByLabelText(/cnic/i), '3520212345671')
  await user.selectOptions(screen.getByLabelText(/doctor/i), '11')
}

async function submit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /register patient/i }))
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedDoctors.mockResolvedValue(DOCTORS)
})

describe('RegisterPatientPage', () => {
  it('loads eligible doctors into the select', async () => {
    renderPage()
    const select = await screen.findByLabelText(/doctor/i)
    await waitFor(() =>
      expect(select).toHaveTextContent('Dr. Sara Khan'),
    )
    expect(select).toHaveTextContent('Dr. Ali Raza')
  })

  it('shows an empty-doctor state and disables submit', async () => {
    mockedDoctors.mockResolvedValue([])
    renderPage()
    expect(
      await screen.findByText(/no active doctors are available/i),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /register patient/i }),
    ).toBeDisabled()
  })

  it('validates required fields and cnic/phone rule without calling API', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByLabelText(/doctor/i)
    await submit(user)

    expect(await screen.findByText('Patient name is required.')).toBeInTheDocument()
    expect(screen.getByText('Select a doctor.')).toBeInTheDocument()
    expect(screen.getByText('CNIC or phone number is required.')).toBeInTheDocument()
    expect(mockedRegister).not.toHaveBeenCalled()
  })

  it('rejects a malformed CNIC client-side', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByLabelText(/doctor/i)
    await user.type(screen.getByLabelText(/patient name/i), 'Test')
    await user.type(screen.getByLabelText(/cnic/i), '12345')
    await user.selectOptions(screen.getByLabelText(/doctor/i), '11')
    await submit(user)

    expect(
      await screen.findByText('CNIC must contain exactly 13 digits.'),
    ).toBeInTheDocument()
    expect(mockedRegister).not.toHaveBeenCalled()
  })

  it('submits the exact payload and shows returned IDs on success', async () => {
    mockedRegister.mockResolvedValue(RESULT)
    const user = userEvent.setup()
    renderPage()
    await screen.findByLabelText(/doctor/i)

    await fillRequired(user)
    await user.type(screen.getByLabelText(/phone/i), '0300-1234567')
    await user.selectOptions(screen.getByLabelText(/priority/i), 'Emergency')
    await submit(user)

    await waitFor(() => expect(mockedRegister).toHaveBeenCalledTimes(1))
    const payload = mockedRegister.mock.calls[0][0]
    expect(payload).toMatchObject({
      patient_name: 'Ayesha Khan',
      cnic: '3520212345671',
      phone: '0300-1234567',
      doctor_id: 11,
      priority: 'Emergency',
    })

    expect(await screen.findByText('Patient registered')).toBeInTheDocument()
    expect(screen.getByText('PAT-000042')).toBeInTheDocument()
    expect(screen.getByText('VIS-2026-00007')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /back to directory/i }),
    ).toHaveAttribute('href', '/patients')
  })

  it('prevents duplicate submissions while pending', async () => {
    let resolveReg: (r: PatientVisitResponse) => void = () => {}
    mockedRegister.mockImplementation(
      () => new Promise<PatientVisitResponse>((res) => { resolveReg = res }),
    )
    const user = userEvent.setup()
    renderPage()
    await screen.findByLabelText(/doctor/i)
    await fillRequired(user)

    const btn = screen.getByRole('button', { name: /registering|register patient/i })
    await user.click(btn)
    await user.click(btn)
    expect(mockedRegister).toHaveBeenCalledTimes(1)
    resolveReg(RESULT)
  })

  it('shows the 409 duplicate message', async () => {
    mockedRegister.mockRejectedValue(
      new ApiError(409, 'A patient with this CNIC or phone number already exists.'),
    )
    const user = userEvent.setup()
    renderPage()
    await screen.findByLabelText(/doctor/i)
    await fillRequired(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /already exists/i,
    )
  })

  it('maps 422 field errors onto inputs', async () => {
    mockedRegister.mockRejectedValue(
      new ApiError(422, 'Validation failed', [
        { loc: ['body', 'phone'], msg: 'phone: value is not a valid phone' },
      ]),
    )
    const user = userEvent.setup()
    renderPage()
    await screen.findByLabelText(/doctor/i)
    await fillRequired(user)
    await submit(user)

    await waitFor(() =>
      expect(mockedRegister).toHaveBeenCalled(),
    )
    // Field error rendered (FormField shows role=alert text).
    expect(
      await screen.findAllByText(/value is not a valid phone/i),
    ).not.toHaveLength(0)
  })

  it('shows access-denied on 403', async () => {
    mockedRegister.mockRejectedValue(new ApiError(403, 'forbidden'))
    const user = userEvent.setup()
    renderPage()
    await screen.findByLabelText(/doctor/i)
    await fillRequired(user)
    await submit(user)

    expect(await screen.findByText('Access denied')).toBeInTheDocument()
  })
})
