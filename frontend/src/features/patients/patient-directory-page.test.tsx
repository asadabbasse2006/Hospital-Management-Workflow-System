import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/services/api-client'
import { useAuth } from '@/features/auth/use-auth'
import { PatientDirectoryPage } from './patient-directory-page'
import { searchPatients } from './patient-service'
import type { PatientRead } from './patient-service'

vi.mock('@/features/patients/patient-service', () => ({
  searchPatients: vi.fn(),
  updatePatient: vi.fn(),
  createReturnVisit: vi.fn(),
  listActiveDoctors: vi.fn(),
  getPatientVisitHistory: vi.fn(),
  VISIT_HISTORY_PAGE_SIZE: 20,
}))

vi.mock('@/features/auth/use-auth', () => ({ useAuth: vi.fn() }))

const mockedSearch = vi.mocked(searchPatients)
const mockedUseAuth = vi.mocked(useAuth)

const ADMIN_AUTH = {
  user: {
    id: 1,
    username: 'admin',
    full_name: 'Admin',
    role: 'Admin',
    department_id: null,
  },
  isAuthenticated: true,
  isLoading: false,
  login: vi.fn(),
  logout: vi.fn(),
  expireSession: vi.fn(),
}

function patient(overrides: Partial<PatientRead> = {}): PatientRead {
  return {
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
    ...overrides,
  }
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PatientDirectoryPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function searchFor(term: string) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText(/search patients/i), term)
  await user.click(screen.getByRole('button', { name: 'Search' }))
  return user
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedUseAuth.mockReturnValue(ADMIN_AUTH)
})

describe('PatientDirectoryPage', () => {
  it('shows the initial prompt and does not query without input', () => {
    renderPage()
    expect(screen.getByText('Search for a patient')).toBeInTheDocument()
    expect(mockedSearch).not.toHaveBeenCalled()
    // Search button disabled until input.
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled()
  })

  it('renders results with the verified columns after a search', async () => {
    mockedSearch.mockResolvedValue([patient()])
    renderPage()

    await searchFor('PAT-000001')

    expect(await screen.findByText('PAT-000001')).toBeInTheDocument()
    expect(screen.getByText('Ayesha Khan')).toBeInTheDocument()
    expect(screen.getByText('3520212345671')).toBeInTheDocument()
    expect(screen.getByText('+923001234567')).toBeInTheDocument()
    expect(screen.getByText('Female')).toBeInTheDocument()
    expect(screen.getByText('1 result')).toBeInTheDocument()
    expect(mockedSearch).toHaveBeenCalledWith('PAT-000001')
  })

  it('supports CNIC and phone searches (raw input forwarded)', async () => {
    mockedSearch.mockResolvedValue([])
    renderPage()

    await searchFor('3520212345671')
    await waitFor(() => expect(mockedSearch).toHaveBeenCalledWith('3520212345671'))
    expect(await screen.findByText(/No matching patients/)).toBeInTheDocument()
  })

  it('shows the no-results state', async () => {
    mockedSearch.mockResolvedValue([])
    renderPage()
    await searchFor('nobody')

    expect(await screen.findByText('No matching patients')).toBeInTheDocument()
  })

  it('shows loading while the request is in flight', async () => {
    mockedSearch.mockReturnValue(new Promise(() => {}))
    renderPage()
    await searchFor('PAT-1')

    expect(await screen.findByRole('status')).toHaveTextContent('Searching')
  })

  it('shows an error state with retry on failure', async () => {
    mockedSearch.mockRejectedValueOnce(new ApiError(500, 'boom'))
    renderPage()
    await searchFor('PAT-1')

    expect(await screen.findByText('Search failed')).toBeInTheDocument()
    mockedSearch.mockResolvedValue([patient()])
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument()
  })

  it('shows access-denied on 403 without logging out', async () => {
    mockedSearch.mockRejectedValue(new ApiError(403, 'forbidden'))
    renderPage()
    await searchFor('PAT-1')

    expect(await screen.findByText('Access denied')).toBeInTheDocument()
    expect(screen.queryByText('Search failed')).not.toBeInTheDocument()
  })

  it('clear resets to the initial state', async () => {
    mockedSearch.mockResolvedValue([patient()])
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText(/search patients/i), 'PAT-1')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByText('PAT-000001')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.getByText('Search for a patient')).toBeInTheDocument()
    expect(screen.queryByText('PAT-000001')).not.toBeInTheDocument()
  })

  it('does not fire a request for whitespace-only input', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText(/search patients/i), '   ')
    // Button stays disabled for blank input.
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled()
    expect(mockedSearch).not.toHaveBeenCalled()
  })

  it('uses the latest search term — newer results win', async () => {
    let resolveSecond: (p: PatientRead[]) => void = () => {}
    mockedSearch
      .mockResolvedValueOnce([patient({ patient_id: 'PAT-OLD', patient_name: 'Old Result' })])
      .mockImplementationOnce(
        () =>
          new Promise<PatientRead[]>((res) => {
            resolveSecond = res
          }),
      )
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText(/search patients/i), 'first')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByText('Old Result')).toBeInTheDocument()

    await user.clear(screen.getByLabelText(/search patients/i))
    await user.type(screen.getByLabelText(/search patients/i), 'second')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    resolveSecond([patient({ patient_id: 'PAT-NEW', patient_name: 'New Result' })])

    expect(await screen.findByText('New Result')).toBeInTheDocument()
    expect(screen.queryByText('Old Result')).not.toBeInTheDocument()
  })

  it('renders nullable fields safely and never shows pagination', async () => {
    mockedSearch.mockResolvedValue([
      patient({ cnic: null, phone: null, gender: null, date_of_birth: null, father_or_husband_name: null }),
    ])
    renderPage()
    await searchFor('PAT-1')

    expect(await screen.findByText('PAT-000001')).toBeInTheDocument()
    // Em-dash placeholders, not "null"/"undefined".
    expect(screen.queryByText(/null|undefined/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: /pagination/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /next|previous/i })).not.toBeInTheDocument()
  })

  it('notes the 20-result cap when the backend returns 20', async () => {
    mockedSearch.mockResolvedValue(
      Array.from({ length: 20 }, (_, i) =>
        patient({ id: i, patient_id: `PAT-${String(i).padStart(6, '0')}` }),
      ),
    )
    renderPage()
    await searchFor('PAT')

    expect(await screen.findByText(/first 20/)).toBeInTheDocument()
  })

  it('makes no patient-detail links (no by-ID endpoint exists)', async () => {
    mockedSearch.mockResolvedValue([patient()])
    renderPage()
    await searchFor('PAT-1')

    await screen.findByText('PAT-000001')
    const table = screen.getByRole('table')
    expect(table.querySelectorAll('a')).toHaveLength(0)
  })
})
