import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { apiClient } from '@/services/api-client'
import type { PatientRead } from './patient-service'
import { EditPatientDialog } from './edit-patient-dialog'

vi.mock('@/features/auth/use-auth')
import { useAuth } from '@/features/auth/use-auth'

const mockUseAuth = vi.mocked(useAuth)

const patient: PatientRead = {
  id: 1,
  patient_id: 'PAT-000001',
  patient_name: 'Ayesha Khan',
  father_or_husband_name: 'Muhammad Khan',
  location: 'Lahore',
  phone: '+923001234567',
  cnic: '3520212345671',
  gender: 'Female',
  date_of_birth: '1990-05-15',
  address: 'House 1, Street 2',
  created_at: '2026-01-01T00:00:00Z',
}

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const fakeAdapter = vi.fn()

function renderDialog(role: string | undefined = 'Admin') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <EditPatientDialog
        patient={patient}
        open
        onOpenChange={() => {}}
        role={role}
        onSaved={() => {}}
      />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  fakeAdapter.mockReset()
  apiClient.defaults.adapter = fakeAdapter as never
  mockUseAuth.mockReturnValue({
    user: roleUser(),
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    expireSession: vi.fn(),
  })
})

function roleUser() {
  return {
    id: 1,
    username: 'u',
    full_name: 'U',
    role: 'Admin' as const,
    department_id: null,
  }
}

function findPatchCalls() {
  return fakeAdapter.mock.calls.filter(
    (c) => (c[0] as { method?: string })?.method === 'patch',
  )
}

describe('EditPatientDialog', () => {
  it('prefills fields from the search result — no detail request', async () => {
    renderDialog()
    expect(await screen.findByDisplayValue('Ayesha Khan')).toBeInTheDocument()
    expect(screen.getByDisplayValue('3520212345671')).toBeInTheDocument()
    expect(screen.getByDisplayValue('+923001234567')).toBeInTheDocument()
    expect(fakeAdapter).not.toHaveBeenCalled()
  })

  it('keeps CNIC read-only', async () => {
    renderDialog()
    const cnic = await screen.findByDisplayValue('3520212345671')
    expect(cnic).toHaveAttribute('readonly')
  })

  it('sends only changed fields on save (omitted-vs-null semantics)', async () => {
    fakeAdapter.mockImplementation(async (config: unknown) => {
      const url = (config as { url?: string }).url ?? ''
      if (url.includes('/auth/csrf')) {
        return { data: { csrf_token: 't' }, status: 200, statusText: 'OK', headers: {}, config }
      }
      return { data: patient, status: 200, statusText: 'OK', headers: {}, config }
    })
    const user = userEvent.setup()
    renderDialog()

    const name = await screen.findByDisplayValue('Ayesha Khan')
    await user.clear(name)
    await user.type(name, 'Ayesha Bibi')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(findPatchCalls()).toHaveLength(1))
    const call = findPatchCalls()[0][0] as { data: string }
    expect(JSON.parse(call.data)).toEqual({ patient_name: 'Ayesha Bibi' })
  })

  it('sends explicit null when a field is cleared', async () => {
    fakeAdapter.mockImplementation(async (config: unknown) => {
      const url = (config as { url?: string }).url ?? ''
      if (url.includes('/auth/csrf')) {
        return { data: { csrf_token: 't' }, status: 200, statusText: 'OK', headers: {}, config }
      }
      return { data: patient, status: 200, statusText: 'OK', headers: {}, config }
    })
    const user = userEvent.setup()
    renderDialog()

    const location = await screen.findByDisplayValue('Lahore')
    await user.clear(location)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(findPatchCalls()).toHaveLength(1))
    const call = findPatchCalls()[0][0] as { data: string }
    expect(JSON.parse(call.data)).toEqual({ location: null })
  })

  it('closes without a request when nothing changed', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const queryClient = new QueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <EditPatientDialog
          patient={patient}
          open
          onOpenChange={onOpenChange}
          role="Admin"
          onSaved={() => {}}
        />
      </QueryClientProvider>,
    )
    await screen.findByDisplayValue('Ayesha Khan')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(findPatchCalls()).toHaveLength(0)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('Doctor sees phone read-only; Admin sees it editable', async () => {
    const { unmount } = renderDialog('Doctor')
    const phoneReadonly = await screen.findByDisplayValue('+923001234567')
    expect(phoneReadonly).toHaveAttribute('readonly')
    unmount()

    renderDialog('Admin')
    const phoneEditable = await screen.findByDisplayValue('+923001234567')
    expect(phoneEditable).not.toHaveAttribute('readonly')
  })

  it('Doctor submit never includes phone even if form differs', async () => {
    fakeAdapter.mockImplementation(async (config: unknown) => {
      const url = (config as { url?: string }).url ?? ''
      if (url.includes('/auth/csrf')) {
        return { data: { csrf_token: 't' }, status: 200, statusText: 'OK', headers: {}, config }
      }
      return { data: patient, status: 200, statusText: 'OK', headers: {}, config }
    })
    const user = userEvent.setup()
    renderDialog('Doctor')
    const name = await screen.findByDisplayValue('Ayesha Khan')
    await user.clear(name)
    await user.type(name, 'Ayesha Bibi')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(findPatchCalls()).toHaveLength(1))
    const call = findPatchCalls()[0][0] as { data: string }
    expect(JSON.parse(call.data)).toEqual({ patient_name: 'Ayesha Bibi' })
    expect(JSON.parse(call.data)).not.toHaveProperty('phone')
  })

  it('403 shows access-denied panel without logout', async () => {
    fakeAdapter.mockRejectedValue({
      message: 'Request failed',
      response: { status: 403, data: { detail: 'Not allowed' } },
      isAxiosError: true,
    })
    const user = userEvent.setup()
    renderDialog()
    const name = await screen.findByDisplayValue('Ayesha Khan')
    await user.clear(name)
    await user.type(name, 'New Name')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(
      await screen.findByText(/do not have permission to edit/i),
    ).toBeInTheDocument()
  })

  it('404 shows a neutral message without existence hints', async () => {
    fakeAdapter.mockRejectedValue({
      message: 'Request failed',
      response: { status: 404, data: { detail: 'Patient not found' } },
      isAxiosError: true,
    })
    const user = userEvent.setup()
    renderDialog('Doctor')
    const name = await screen.findByDisplayValue('Ayesha Khan')
    await user.clear(name)
    await user.type(name, 'New Name')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(
      await screen.findByText('This patient record could not be updated.'),
    ).toBeInTheDocument()
  })

  it('422 maps field errors to inputs', async () => {
    fakeAdapter.mockRejectedValue({
      message: 'Request failed',
      response: {
        status: 422,
        data: {
          detail: [
            { loc: ['body', 'patient_name'], msg: 'String should have at most 150 characters', type: 'value_error' },
          ],
        },
      },
      isAxiosError: true,
    })
    const user = userEvent.setup()
    renderDialog()
    const name = await screen.findByDisplayValue('Ayesha Khan')
    await user.clear(name)
    await user.type(name, 'B')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(screen.getByText(/at most 150 characters/i)).toBeInTheDocument(),
    )
  })

  it('prevents duplicate submission while pending', async () => {
    const pending = deferred<unknown>()
    fakeAdapter.mockImplementation((config: unknown) => {
      const url = (config as { url?: string }).url ?? ''
      if (url.includes('/auth/csrf')) {
        return Promise.resolve({ data: { csrf_token: 't' }, status: 200, statusText: 'OK', headers: {}, config })
      }
      return pending.promise as never
    })
    const user = userEvent.setup()
    renderDialog()
    const name = await screen.findByDisplayValue('Ayesha Khan')
    await user.clear(name)
    await user.type(name, 'New Name')

    const save = screen.getByRole('button', { name: 'Save changes' })
    await user.click(save)
    await user.click(save)
    await waitFor(() => expect(findPatchCalls()).toHaveLength(1))
  })

  it('validates required name before submit', async () => {
    const user = userEvent.setup()
    renderDialog()
    const name = await screen.findByDisplayValue('Ayesha Khan')
    await user.clear(name)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText(/cannot be empty/i)).toBeInTheDocument()
    expect(findPatchCalls()).toHaveLength(0)
  })
})
