import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  AcceptInvitationInput,
  ForgotPasswordInput,
  Me,
  RegisterInput,
  ResetPasswordInput,
  SignInInput,
} from '@orderflow/shared'
import { api, ApiError } from '@/lib/api'

export const meQueryKey = ['me'] as const

/** Who is signed in and in which store. `null` when nobody is (401). */
export function useMe() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: async ({ signal }) => {
      try {
        return await api.get<Me>('/auth/me', signal)
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null
        throw error
      }
    },
    staleTime: 30_000,
    retry: (count, error) => !(error instanceof ApiError) && count < 2,
  })
}

/** Stores the `Me` an auth call answered with, so routing follows at once. */
export function useSetMe() {
  const client = useQueryClient()
  return (me: Me | null) => client.setQueryData(meQueryKey, me)
}

export function useSignOut() {
  const setMe = useSetMe()
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api.post<void>('/auth/sign-out'),
    onSettled: () => {
      setMe(null)
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== meQueryKey[0] })
    },
  })
}

export function useRegister() {
  const setMe = useSetMe()
  return useMutation({
    mutationFn: (input: RegisterInput) => api.post<Me>('/auth/register', input),
    onSuccess: setMe,
  })
}

export function useVerifyEmail() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (token: string) => api.post<void>('/auth/email/verify', { token }),
    onSuccess: () => client.invalidateQueries({ queryKey: meQueryKey }),
  })
}

export function useResendConfirmation() {
  return useMutation({ mutationFn: () => api.post<void>('/auth/email/resend') })
}

export function useSignIn() {
  const setMe = useSetMe()
  return useMutation({
    mutationFn: (input: SignInInput) => api.post<Me>('/auth/sign-in', input),
    onSuccess: setMe,
  })
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (input: ForgotPasswordInput) => api.post<void>('/auth/password/forgot', input),
  })
}

/** The reset ends every session, this browser's included: the person signs in again. */
export function useResetPassword() {
  const setMe = useSetMe()
  return useMutation({
    mutationFn: (input: ResetPasswordInput) => api.post<void>('/auth/password/reset', input),
    onSuccess: () => setMe(null),
  })
}

export function useAcceptInvitation() {
  const setMe = useSetMe()
  return useMutation({
    mutationFn: (input: AcceptInvitationInput) => api.post<Me>('/auth/invitations/accept', input),
    onSuccess: setMe,
  })
}
