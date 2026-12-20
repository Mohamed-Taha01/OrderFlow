import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { StoreLogo, StoreSettings, StoreSettingsUpdate } from '@orderflow/shared'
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
      // The admin layout shows the store name from `me` (features/admin/auth meQueryKey).
      void client.invalidateQueries({ queryKey: ['me'] })
    },
  })
}

/** specs/012-release-candidate research.md R4: the logo is its own action. */
export function useUploadLogo() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData()
      form.append('file', file)
      return api.put<StoreLogo>('/admin/settings/logo', form)
    },
    onSuccess: ({ logoUrl }) =>
      client.setQueryData<StoreSettings>(settingsQueryKey, (settings) => settings && { ...settings, logoUrl }),
  })
}

export function useRemoveLogo() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api.delete<void>('/admin/settings/logo'),
    onSuccess: () =>
      client.setQueryData<StoreSettings>(settingsQueryKey, (settings) => settings && { ...settings, logoUrl: null }),
  })
}
