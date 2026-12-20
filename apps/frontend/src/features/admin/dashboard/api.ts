import { useQuery } from '@tanstack/react-query'
import type { DashboardView } from '@orderflow/shared'
import { api } from '@/lib/api'

export const dashboardQueryKey = ['dashboard'] as const

/** FR-006: on opening, on returning to the window, and every minute while open (research.md R11). */
export const DASHBOARD_REFRESH_MS = 60_000

export function useDashboard() {
  return useQuery({
    queryKey: dashboardQueryKey,
    queryFn: ({ signal }) => api.get<DashboardView>('/admin/dashboard', signal),
    staleTime: 0,
    refetchInterval: DASHBOARD_REFRESH_MS,
    refetchOnWindowFocus: true,
  })
}
