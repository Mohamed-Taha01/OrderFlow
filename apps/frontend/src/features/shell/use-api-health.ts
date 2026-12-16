import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

export type HealthReport = {
  status: 'ok' | 'degraded'
  checks: {
    database: 'up' | 'down'
    redis: 'up' | 'down'
  }
}

export function useApiHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => api.get<HealthReport>('/health', signal),
    refetchInterval: 30_000,
  })
}
