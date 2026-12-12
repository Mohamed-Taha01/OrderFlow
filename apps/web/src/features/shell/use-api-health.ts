import { useQuery } from '@tanstack/react-query'
import { apiGet, type HealthReport } from '@/lib/api'

export function useApiHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: () => apiGet<HealthReport>('/api/health'),
    refetchInterval: 30_000,
  })
}
