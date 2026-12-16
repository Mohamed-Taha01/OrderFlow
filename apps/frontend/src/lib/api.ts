export type HealthReport = {
  status: 'ok' | 'degraded'
  checks: {
    database: 'up' | 'down'
    redis: 'up' | 'down'
  }
}

export async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(path)
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`)
  }
  return response.json() as Promise<T>
}
