import { useQuery } from '@tanstack/react-query'
import type { PublicStore } from '@orderflow/shared'
import { api, ApiError } from '@/lib/api'

/** The store this address names (US6). `null` for an unknown or disabled store. */
export function usePublicStore(slug: string) {
  return useQuery({
    queryKey: ['public-store', slug],
    queryFn: async ({ signal }) => {
      try {
        return await api.get<PublicStore>(`/public/stores/${encodeURIComponent(slug)}`, signal)
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }
    },
    staleTime: 5 * 60_000,
  })
}
