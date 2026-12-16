import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { CreateStoreInput, Me } from '@orderflow/shared'
import { api } from '@/lib/api'

const meQueryKey = ['me'] as const

export function useCreateStore() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateStoreInput) => api.post<Me>('/admin/stores', input),
    onSuccess: (me) => client.setQueryData(meQueryKey, me),
  })
}
