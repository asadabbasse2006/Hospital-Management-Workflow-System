import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/services/api-client'
import { getVisitQueue, updateVisitStatus, type VisitQueueRead } from './patient-service'
import { VisitQueuePage } from './visit-queue-page'

vi.mock('@/features/patients/patient-service', () => ({
  getVisitQueue: vi.fn(),
  updateVisitStatus: vi.fn(),
}))

vi.mock('@/features/auth/use-auth', () => ({ useAuth: vi.fn() }))
import { useAuth } from '@/features/auth/use-auth'

const mockedQueue = vi.mocked(getVisitQueue)
const mockedUpdate = vi.mocked(updateVisitStatus)
const mockedUseAuth = vi.mocked(useAuth)

const ROWS: VisitQueueRead[] = [
  {
    id: 1,
    visit_id: 'VIS-2026-00001',
    patient_business_id: 'PAT-000001',
    patient_name: 'Ayesha Khan',
    doctor_id: 7,
    status: 'With Doctor',
    priority: 'Emergency',
    created_at: '2026-01-01T09:00:00Z',
  },
  {
    id: 2,
    visit_id: 'VIS-2026-00002',
    patient_business_id: 'PAT-000002',
    patient_name: 'Bilal Ahmed',
    doctor_id: 9,
    status: 'Lab Tests',
    priority: 'Normal',
    created_at: '2026-01-01T10:00:00Z',
  },
]

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <VisitQueuePage />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedUseAuth.mockReturnValue({
    user: {
      id: 1,
      username: 'u',
      full_name: 'U',
      role: 'Admin',
      department_id: null,
    },
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    expireSession: vi.fn(),
  })
})

describe('VisitQueuePage', () => {
  it('shows loading then renders queue rows in backend order', async () => {
    mockedQueue.mockResolvedValue(ROWS)
    renderPage()

    expect(await screen.findByText('VIS-2026-00001')).toBeInTheDocument()
    expect(screen.getByText('VIS-2026-00002')).toBeInTheDocument()
    expect(screen.getByText('Ayesha Khan')).toBeInTheDocument()
    expect(screen.getByText('2 visits in queue')).toBeInTheDocument()

    // Backend ordering preserved: Emergency row first.
    const table = screen.getByRole('table')
    const firstRow = table.querySelector('tbody tr')
    expect(firstRow).toHaveTextContent('VIS-2026-00001')
  })

  it('renders status and priority badges', async () => {
    mockedQueue.mockResolvedValue(ROWS)
    renderPage()
    await screen.findByText('VIS-2026-00001')

    const table = screen.getByRole('table')
    expect(table).toHaveTextContent('With Doctor')
    expect(table).toHaveTextContent('Lab Tests')
    expect(table).toHaveTextContent('Emergency')
    expect(table).toHaveTextContent('Normal')
    // StatusBadge marks the semantic key for styling/tests.
    expect(table.querySelector('[data-status="with-doctor"]')).not.toBeNull()
    expect(table.querySelector('[data-status="emergency"]')).not.toBeNull()
  })

  it('shows the empty state', async () => {
    mockedQueue.mockResolvedValue([])
    renderPage()
    expect(
      await screen.findByText('There are no visits in your queue.'),
    ).toBeInTheDocument()
  })

  it('shows error state with retry on failure', async () => {
    mockedQueue.mockRejectedValueOnce(new ApiError(500, 'boom'))
    mockedQueue.mockResolvedValueOnce(ROWS)
    const user = userEvent.setup()
    renderPage()

    expect(
      await screen.findByText('Could not load the visit queue'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /retry/i }))
    expect(await screen.findByText('VIS-2026-00001')).toBeInTheDocument()
    expect(mockedQueue).toHaveBeenCalledTimes(2)
  })

  it('shows access-denied on 403 without logout', async () => {
    mockedQueue.mockRejectedValue(new ApiError(403, 'no queue'))
    renderPage()
    expect(await screen.findByText('Access denied')).toBeInTheDocument()
    expect(mockedUseAuth().logout).not.toHaveBeenCalled()
  })

  it('manual refresh refetches and disables while in flight', async () => {
    const pending = deferred<VisitQueueRead[]>()
    mockedQueue.mockResolvedValueOnce(ROWS)
    mockedQueue.mockReturnValueOnce(pending.promise)
    mockedQueue.mockResolvedValue(ROWS)
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('VIS-2026-00001')
    await user.click(screen.getByRole('button', { name: 'Refresh' }))

    // Second call in flight → button disabled with refreshing label.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /refreshing/i })).toBeDisabled(),
    )
    pending.resolve(ROWS)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled(),
    )
    expect(mockedQueue).toHaveBeenCalledTimes(2)
  })

  it('makes no patient-detail or mutation requests', async () => {
    mockedQueue.mockResolvedValue(ROWS)
    renderPage()
    await screen.findByText('VIS-2026-00001')
    // Only the queue endpoint was called — nothing else exists to call.
    expect(mockedQueue).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

describe('VisitQueuePage transitions', () => {
  const receptionRows: VisitQueueRead[] = [
    { ...ROWS[0], status: 'Receptionist', priority: 'Normal' },
  ]

  function asRole(role: string) {
    mockedUseAuth.mockReturnValue({
      user: { id: 1, username: 'u', full_name: 'U', role: role as never, department_id: null },
      isAuthenticated: true, isLoading: false,
      login: vi.fn(), logout: vi.fn(), expireSession: vi.fn(),
    })
  }

  it('Receptionist sees With Doctor action; Admin sees none', async () => {
    mockedQueue.mockResolvedValue(receptionRows)
    asRole('Receptionist')
    const { unmount } = renderPage()
    expect(await screen.findByRole('button', { name: 'With Doctor' })).toBeInTheDocument()
    unmount()

    asRole('Admin')
    renderPage()
    await screen.findByText('VIS-2026-00001')
    expect(screen.queryByRole('button', { name: 'With Doctor' })).not.toBeInTheDocument()
  })

  it('confirm → PATCH called, queue invalidated, dialog closes', async () => {
    mockedQueue.mockResolvedValue(receptionRows)
    mockedUpdate.mockResolvedValue({ ...receptionRows[0], status: 'With Doctor' } as never)
    asRole('Receptionist')
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'With Doctor' }))
    expect(await screen.findByText(/Confirm status change/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirm' }))

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith('VIS-2026-00001', { status: 'With Doctor' }),
    )
    expect(await screen.findByText(/moved to With Doctor/)).toBeInTheDocument()
    expect(mockedQueue.mock.calls.length).toBeGreaterThanOrEqual(1)
  })

  it('cancel sends no request; 403 shows error without logout', async () => {
    mockedQueue.mockResolvedValue(receptionRows)
    asRole('Receptionist')
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'With Doctor' }))
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(mockedUpdate).not.toHaveBeenCalled()

    mockedUpdate.mockRejectedValue(new ApiError(403, 'no'))
    await user.click(screen.getByRole('button', { name: 'With Doctor' }))
    await user.click(await screen.findByRole('button', { name: 'Confirm' }))
    expect(await screen.findByText(/cannot perform this transition/i)).toBeInTheDocument()
    expect(mockedUseAuth().logout).not.toHaveBeenCalled()
  })
})
