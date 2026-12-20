import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { StoreSettings, StoreSettingsUpdate } from '@orderflow/shared'
import { api } from '@/lib/api'

/** specs/011-daily-dashboard contracts/http-api.md § SettingsAdminController. */
export const settingsQueryKey = ['settings'] as const

export function useSettings() {
  return useQuery({
    queryKey: settingsQueryKey,
    queryFn: ({ signal }) => api.get<StoreSettings>('/admin/settings', signal),
    retry: false,
  })
}

/** Sends only the changed fields; the threshold also moves the dashboard's low-stock counter. */
export function useUpdateSettings() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: StoreSettingsUpdate) => api.patch<StoreSettings>('/admin/settings', input),
    onSuccess: (settings) => {
      client.setQueryData(settingsQueryKey, settings)
      void client.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}
