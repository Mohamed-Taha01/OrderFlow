import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AddMemberInput, MemberSummary, UpdateMemberInput } from '@orderflow/shared'
import { api } from '@/lib/api'

export const membersQueryKey = ['members'] as const

export function useMembers() {
  return useQuery({
    queryKey: membersQueryKey,
    queryFn: ({ signal }) => api.get<MemberSummary[]>('/admin/members', signal),
  })
}

export function useAddMember() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: AddMemberInput) => api.post<MemberSummary>('/admin/members', input),
    onSuccess: () => client.invalidateQueries({ queryKey: membersQueryKey }),
  })
}

export function useUpdateMember() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateMemberInput & { id: string }) =>
      api.patch<MemberSummary>(`/admin/members/${id}`, input),
    onSuccess: () => client.invalidateQueries({ queryKey: membersQueryKey }),
  })
}

export function useResendInvitation() {
  return useMutation({
    mutationFn: (id: string) => api.post<void>(`/admin/members/${id}/invitation`),
  })
}
