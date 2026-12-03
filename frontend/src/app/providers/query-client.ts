import { QueryClient } from '@tanstack/react-query'
import { ApiError } from '@/services/api-client'

/**
 * Central TanStack Query client with hospital-app defaults:
 * - Short staleTime: clinical/admin data should feel fresh without refetch
 *   storms; mutations invalidate explicitly per feature.
 * - No automatic retries for 4xx (client/auth errors won't self-heal);
 *   one retry for network failures and 5xx.
 * - No refetch on window focus — staff share workstations.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (failureCount >= 2) return false
        // ApiError carries the HTTP status; axios/network errors have none.
        const status = error instanceof ApiError ? error.status : 0
        if (status >= 400 && status < 500) return false
        return true
      },
    },
    mutations: {
      retry: 0,
    },
  },
})
