import { render, screen } from '@testing-library/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AppProviders } from './app-providers'
import { queryClient } from './query-client'
import { fetchMe } from '@/features/auth/auth-service'
import { ApiError } from '@/services/api-client'

vi.mock('@/features/auth/auth-service', () => ({
  fetchMe: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}))

const mockedFetchMe = vi.mocked(fetchMe)

/** Probe proving hooks can reach the mounted QueryClient. */
function QueryProbe() {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['providers-probe'],
    queryFn: () => Promise.resolve('probe-data'),
    staleTime: Number.POSITIVE_INFINITY,
  })

  return (
    <output>
      {client === queryClient ? 'client-ok' : 'client-mismatch'}:
      {query.data ?? 'pending'}
    </output>
  )
}

describe('AppProviders', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    queryClient.clear()
    mockedFetchMe.mockRejectedValue(new ApiError(401, 'no session'))
  })

  it('mounts the shared QueryClient for descendant hooks', async () => {
    render(
      <AppProviders>
        <QueryProbe />
      </AppProviders>,
    )

    // The probe query resolves without any backend — pure client state.
    expect(await screen.findByText('client-ok:probe-data')).toBeInTheDocument()
  })
})
