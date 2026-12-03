import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { apiClient } from '@/services/api-client'
import type { PatientRead } from './patient-service'
import { NewVisitDialog } from './new-visit-dialog'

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

const DOCTORS = [
  { user_id: 7, full_name: 'Dr. Sara Ahmed', username: 'sara', department: 'Cardiology', is_active: true },
  { user_id: 9, full_name: 'Dr. Imran Sheikh', username: 'imran', department: null, is_active: true },
]

const VISIT = {
  id: 5,
  visit_id: 'VIS-2026-00042',
  doctor_id: 7,
  status: 'Receptionist',
  priority: 'Normal',
  created_at: '2026-01-02T00:00:00Z',
  closed_at: null,
}

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const fakeAdapter = vi.fn()

interface ReqConfig {
  url?: string
  method?: string
  data?: string
}

function callsMatching(pred: (c: ReqConfig) => boolean) {
  return fakeAdapter.mock.calls
    .map((c) => c[0] as ReqConfig)
    .filter(pred)
}

function renderDialog(onCreated = vi.fn(), onOpenChange = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      <NewVisitDialog
        patient={patient}
        open
        onOpenChange={onOpenChange}
        onCreated={onCreated}
      />
    </QueryClientProvider>,
  )
  return { onCreated, onOpenChange }
}

/** Adapter handling doctors GET + CSRF + visit POST. */
function happyPathAdapter(visitPost?: (config: ReqConfig) => unknown) {
  fakeAdapter.mockImplementation(async (config: ReqConfig) => {
    const url = config.url ?? ''
    if (url.includes('/auth/csrf')) {
      return { data: { csrf_token: 't' }, status: 200, statusText: 'OK', headers: {}, config }
    }
    if (url.includes('/doctors')) {
      return { data: DOCTORS, status: 200, statusText: 'OK', headers: {}, config }
    }
    if (url.includes('/visits') && config.method === 'post') {
      const custom = visitPost?.(config) as
        | { status: number; data: unknown }
        | undefined
      if (custom) {
        if (custom.status >= 400) {
          return Promise.reject({
            message: 'Request failed',
            response: { status: custom.status, data: custom.data },
            isAxiosError: true,
          })
        }
        return {
          data: custom.data ?? { patient, visit: VISIT },
          status: custom.status,
          statusText: 'OK',
          headers: {},
          config,
        }
      }
      return {
        data: { patient, visit: VISIT },
        status: 201,
        statusText: 'Created',
        headers: {},
        config,
      }
    }
    return Promise.reject({
      message: 'Request failed',
      response: { status: 404, data: { detail: 'Not found' } },
      isAxiosError: true,
    })
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  fakeAdapter.mockReset()
  apiClient.defaults.adapter = fakeAdapter as never
  mockUseAuth.mockReturnValue({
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

describe('NewVisitDialog', () => {
  it('shows the patient identity and loads active doctors', async () => {
    happyPathAdapter()
    renderDialog()
    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument()
    expect(screen.getAllByText(/PAT-000001/).length).toBeGreaterThan(0)
    // Doctor select populated
    const doctorSelect = await screen.findByLabelText(/doctor/i)
    expect((doctorSelect as HTMLSelectElement).value).toBe('')
    expect(
      Array.from((doctorSelect as HTMLSelectElement).options).map((o) => o.text),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Dr. Sara Ahmed'),
        expect.stringContaining('Dr. Imran Sheikh'),
      ]),
    )
  })

  it('submits doctor_id + priority to the visits endpoint and reports visit_id', async () => {
    happyPathAdapter()
    const { onCreated, onOpenChange } = renderDialog()
    const user = userEvent.setup()

    await user.selectOptions(await screen.findByLabelText(/doctor/i), '7')
    await user.click(screen.getByRole('button', { name: 'Register visit' }))

    await waitFor(() =>
      expect(
        callsMatching(
          (c) => c.method === 'post' && (c.url ?? '').includes('/patients/PAT-000001/visits'),
        ),
      ).toHaveLength(1),
    )
    const post = callsMatching(
      (c) => c.method === 'post' && (c.url ?? '').includes('/visits'),
    )[0]
    expect(JSON.parse(post.data ?? '{}')).toEqual({
      doctor_id: 7,
      priority: 'Normal',
    })
    expect(onCreated).toHaveBeenCalledWith('VIS-2026-00042')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('sends Emergency priority when selected', async () => {
    happyPathAdapter()
    renderDialog()
    const user = userEvent.setup()

    await user.selectOptions(screen.getByLabelText(/priority/i), 'Emergency')
    await user.selectOptions(await screen.findByLabelText(/doctor/i), '9')
    await user.click(screen.getByRole('button', { name: 'Register visit' }))

    await waitFor(() =>
      expect(
        callsMatching((c) => c.method === 'post' && (c.url ?? '').includes('/visits')),
      ).toHaveLength(1),
    )
    const post = callsMatching((c) => c.method === 'post')[0]
    expect(JSON.parse(post.data ?? '{}')).toEqual({
      doctor_id: 9,
      priority: 'Emergency',
    })
  })

  it('requires a doctor before submitting', async () => {
    happyPathAdapter()
    renderDialog()
    const user = userEvent.setup()
    await screen.findByLabelText(/doctor/i)
    await user.click(screen.getByRole('button', { name: 'Register visit' }))
    expect(await screen.findByText(/please select a doctor/i)).toBeInTheDocument()
    expect(
      callsMatching((c) => c.method === 'post' && (c.url ?? '').includes('/visits')),
    ).toHaveLength(0)
  })

  it('shows loading, empty, and error states for doctor lookup', async () => {
    // Empty doctors
    fakeAdapter.mockImplementation(async (config: ReqConfig) => {
      const url = config.url ?? ''
      if (url.includes('/doctors')) {
        return { data: [], status: 200, statusText: 'OK', headers: {}, config }
      }
      return { data: {}, status: 404, statusText: 'NF', headers: {}, config }
    })
    const { unmount } = render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <NewVisitDialog patient={patient} open onOpenChange={() => {}} onCreated={() => {}} />
      </QueryClientProvider>,
    )
    expect(
      await screen.findByText(/No active doctors are available/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Register visit' })).toBeDisabled()
    unmount()

    // Error + retry
    fakeAdapter.mockImplementation(async (config: ReqConfig) => {
      const url = config.url ?? ''
      if (url.includes('/doctors')) {
        return Promise.reject({
          message: 'Request failed',
          response: { status: 500, data: { detail: 'boom' } },
          isAxiosError: true,
        })
      }
      return Promise.reject({
        message: 'Request failed',
        response: { status: 404, data: { detail: 'Not found' } },
        isAxiosError: true,
      })
    })
    renderDialog()
    expect(
      await screen.findByText(/Could not load the doctor list/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('403 shows permission-denied panel', async () => {
    happyPathAdapter((config) => ({
      data: { detail: 'Forbidden' },
      status: 403,
      statusText: 'Forbidden',
      headers: {},
      config,
    }))
    renderDialog()
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText(/doctor/i), '7')
    await user.click(screen.getByRole('button', { name: 'Register visit' }))

    expect(
      await screen.findByText(/do not have permission to register visits/i),
    ).toBeInTheDocument()
  })

  it('404 shows a neutral message', async () => {
    happyPathAdapter((config) => ({
      data: { detail: 'Patient not found' },
      status: 404,
      statusText: 'Not Found',
      headers: {},
      config,
    }))
    renderDialog()
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText(/doctor/i), '7')
    await user.click(screen.getByRole('button', { name: 'Register visit' }))

    expect(
      await screen.findByText(/could not be found for a new visit/i),
    ).toBeInTheDocument()
  })

  it('422 on doctor_id maps to the doctor field', async () => {
    happyPathAdapter((config) => ({
      data: {
        detail: [
          { loc: ['body', 'doctor_id'], msg: 'Input should be greater than 0', type: 'value_error' },
        ],
      },
      status: 422,
      statusText: 'Unprocessable',
      headers: {},
      config,
    }))
    renderDialog()
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText(/doctor/i), '7')
    await user.click(screen.getByRole('button', { name: 'Register visit' }))

    expect(
      await screen.findByText(/not eligible/i),
    ).toBeInTheDocument()
  })

  it('prevents duplicate submission while pending', async () => {
    const pending = deferred<unknown>()
    fakeAdapter.mockImplementation((config: ReqConfig) => {
      const url = config.url ?? ''
      if (url.includes('/auth/csrf')) {
        return Promise.resolve({ data: { csrf_token: 't' }, status: 200, statusText: 'OK', headers: {}, config })
      }
      if (url.includes('/doctors')) {
        return Promise.resolve({ data: DOCTORS, status: 200, statusText: 'OK', headers: {}, config })
      }
      if (config.method === 'post') return pending.promise as never
      return Promise.reject({
        message: 'Request failed',
        response: { status: 404, data: { detail: 'Not found' } },
        isAxiosError: true,
      })
    })
    renderDialog()
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText(/doctor/i), '7')

    const submit = screen.getByRole('button', { name: 'Register visit' })
    await user.click(submit)
    await user.click(submit)
    await waitFor(() =>
      expect(
        callsMatching((c) => c.method === 'post' && (c.url ?? '').includes('/visits')),
      ).toHaveLength(1),
    )
  })
})
