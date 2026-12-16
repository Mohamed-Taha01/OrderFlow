import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { ApiError } from '@/lib/api'

/**
 * FR-020: the API refuses a disabled member on every request with 403
 * `member_disabled`. Whichever request sees it first refreshes `['me']`, and
 * the admin routes then show the disabled notice instead of the store.
 */
function onError(error: unknown) {
  if (
    error instanceof ApiError &&
    error.status === 403 &&
    (error.body as { code?: string } | undefined)?.code === 'member_disabled'
  ) {
    void queryClient.invalidateQueries({ queryKey: ['me'] })
  }
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})
