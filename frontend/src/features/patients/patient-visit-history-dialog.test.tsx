import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { apiClient } from '@/services/api-client'
import type { PatientRead, PatientVisitHistoryPage } from './patient-service'
import { PatientVisitHistoryDialog } from './patient-visit-history-dialog'

vi.mock('@/features/auth/use-auth')
import { useAuth } from '@/features/auth/use-auth'

const mockUseAuth = vi.mocked(useAuth)

const patient: PatientRead = {
  id: 1,
  patient_id: 'PAT-000001',
  patient_name: 'Ayesha Khan',
  cnic: '3520212345671',
  father_or_husband_name: 'Muhammad Khan',
  location: 'Lahore',
  phone: '+923001234567',
  date_of_birth: '1990-05-15',
  gender: 'Female',
  address: null,
  created_at: '2026-01-01T00:00:00Z',
}

const otherPatient: PatientRead = { ...patient, patient_id: 'PAT-000002', patient_name: 'Bilal Ahmed' }

const VISIT = {
  visit_id: 'VIS-2026-00001',
  status: 'Completed',
  priority: 'Emergency',
  doctor_id: 7,
  doctor_name: 'Dr. Sara Ahmed',
  created_at: '2026-01-02T10:30:00',
  closed_at: '2026-01-02T11:15:00',
}

function page(items = [VISIT], total = items.length): PatientVisitHistoryPage {
  return { items, total, limit: 20, offset: 0 }
}

const fakeAdapter = vi.fn()

interface ReqConfig {
  url?: string
  params?: Record<string, unknown>
}

function calls() {
  return fakeAdapter.mock.calls.map((c) => c[0] as ReqConfig)
}

function historyCalls() {
  return calls().filter((c) => (c.url ?? '').includes('/visits'))
}

function renderDialog(opts: {
  open?: boolean
  patient?: PatientRead | null
  role?: string
  onOpenChange?: (o: boolean) => void
} = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      <PatientVisitHistoryDialog
        patient={opts.patient === undefined ? patient : opts.patient}
        open={opts.open ?? true}
        onOpenChange={opts.onOpenChange ?? vi.fn()}
        role={opts.role ?? 'Admin'}
      />
    </QueryClientProvider>,
  )
}

function respondWith(
  handler: (config: ReqConfig) => { status?: number; data: unknown },
) {
  fakeAdapter.mockImplementation(async (config: ReqConfig) => {
    const res = handler(config)
    if ((res.status ?? 200) >= 400) {
      return Promise.reject({
        message: 'Request failed',
        response: { status: res.status, data: res.data },
        isAxiosError: true,
      })
    }
    return {
      data: res.data,
      status: res.status ?? 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  fakeAdapter.mockReset()
  apiClient.defaults.adapter = fakeAdapter as never
  mockUseAuth.mockReturnValue({
    user: {
      id: 1,
      username: 'admin',
      full_name: 'Admin User',
      role: 'Admin',
      department: null,
      is_active: true,
    },
  } as never)
})

describe('PatientVisitHistoryDialog', () => {
  it('does not fetch while closed or without a patient', async () => {
    respondWith(() => ({ data: page() }))
    renderDialog({ open: false })
    renderDialog({ patient: null })
    await waitFor(() => expect(historyCalls()).toHaveLength(0))
  })

  it('fetches on open with limit/offset and shows all required fields', async () => {
    respondWith(() => ({ data: page() }))
    renderDialog()

    expect(await screen.findByText('VIS-2026-00001')).toBeInTheDocument()
    expect(screen.getByText('Dr. Sara Ahmed')).toBeInTheDocument()
    expect(screen.getByText('Completed')).toBeInTheDocument()
    expect(screen.getByText('Emergency')).toBeInTheDocument()
    expect(historyCalls()[0].url).toContain('/patients/PAT-000001/visits')
    expect(historyCalls()[0].params).toMatchObject({ limit: 20, offset: 0 })
  })

  it('shows patient identity in the dialog header', async () => {
    respondWith(() => ({ data: page() }))
    renderDialog()
    expect(await screen.findByText(/Ayesha Khan · PAT-000001/)).toBeInTheDocument()
  })

  it('shows a neutral empty state for Doctor role wording', async () => {
    respondWith(() => ({ data: page([], 0) }))
    renderDialog({ role: 'Doctor' })
    expect(
      await screen.findByText('No visits assigned to you were found for this patient.'),
    ).toBeInTheDocument()
  })

  it('shows generic empty state for non-doctor roles', async () => {
    respondWith(() => ({ data: page([], 0) }))
    renderDialog({ role: 'Admin' })
    expect(
      await screen.findByText('There are no recorded visits for this patient.'),
    ).toBeInTheDocument()
  })

  it('shows access-denied for 403 without retry', async () => {
    respondWith(() => ({ status: 403, data: { detail: 'Forbidden' } }))
    renderDialog()
    expect(await screen.findByText('Access denied')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  })

  it('shows neutral not-found for 404', async () => {
    respondWith(() => ({ status: 404, data: { detail: 'Not found' } }))
    renderDialog()
    expect(await screen.findByText('Patient not found')).toBeInTheDocument()
  })

  it('shows retryable error for 5xx and retries on click', async () => {
    let calls = 0
    respondWith(() => {
      calls += 1
      return calls === 1
        ? { status: 500, data: { detail: 'boom' } }
        : { data: page() }
    })
    renderDialog()
    const retry = await screen.findByRole('button', { name: 'Retry' })
    await userEvent.click(retry)
    expect(await screen.findByText('VIS-2026-00001')).toBeInTheDocument()
    expect(calls).toBe(2)
  })

  it('paginates with Previous/Next and respects total', async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...VISIT,
      visit_id: `VIS-2026-${String(i + 1).padStart(5, '0')}`,
    }))
    const page2 = [
      { ...VISIT, visit_id: 'VIS-2026-00021', created_at: '2025-12-01T09:00:00' },
    ]
    respondWith((config) => {
      const offset = (config.params?.offset as number) ?? 0
      return {
        data: {
          items: offset === 0 ? many : page2,
          total: 21,
          limit: 20,
          offset,
        },
      }
    })
    renderDialog()

    expect(await screen.findByText('VIS-2026-00001')).toBeInTheDocument()
    expect(screen.getByText(/21 visits · page 1 of 2/)).toBeInTheDocument()

    const next = screen.getByRole('button', { name: 'Next' })
    await userEvent.click(next)
    expect(await screen.findByText('VIS-2026-00021')).toBeInTheDocument()
    expect(historyCalls().at(-1)?.params).toMatchObject({ offset: 20 })

    // Page 2 is the last page — Next disabled, Previous enabled.
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }))
    expect(await screen.findByText('VIS-2026-00001')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
  })

  it('resets pagination and never shows the previous patient\'s history', async () => {
    respondWith((config) => {
      const url = config.url ?? ''
      if (url.includes('PAT-000001')) {
        return { data: page([{ ...VISIT, visit_id: 'VIS-PAT1' }], 25) }
      }
      return { data: page([{ ...VISIT, visit_id: 'VIS-PAT2' }], 1) }
    })
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <PatientVisitHistoryDialog
          patient={patient}
          open
          onOpenChange={vi.fn()}
          role="Admin"
        />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('VIS-PAT1')).toBeInTheDocument()

    // Switch patient while open — offset resets, new patient fetches.
    rerender(
      <QueryClientProvider client={queryClient}>
        <PatientVisitHistoryDialog
          patient={otherPatient}
          open
          onOpenChange={vi.fn()}
          role="Admin"
        />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('VIS-PAT2')).toBeInTheDocument()
    expect(screen.queryByText('VIS-PAT1')).not.toBeInTheDocument()
    const lastCall = historyCalls().at(-1)
    expect(lastCall?.url).toContain('PAT-000002')
    expect(lastCall?.params).toMatchObject({ offset: 0 })
  })
})
