import { useMutation } from '@tanstack/react-query'
import type { TrackingLookupInput, TrackingView } from '@orderflow/shared'
import { api } from '@/lib/api'

/**
 * The customer's order lookup (specs/010-shipping-tracking contracts/http-api.md
 * § TrackingPublicController). A mutation, not a query: the phone never
 * enters a query key, a cache, or a URL (research.md R11).
 */
export function useTrackOrder(slug: string) {
  return useMutation({
    mutationFn: (body: TrackingLookupInput) =>
      api.post<TrackingView>(`/public/stores/${encodeURIComponent(slug)}/tracking`, body),
  })
}
