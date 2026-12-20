import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { usePublicStore } from './api'

afterEach(() => vi.unstubAllGlobals())

const answer = (name: string) =>
  new Response(
    JSON.stringify({
      name,
      slug: 'runx',
      logoUrl: null,
      primaryColor: null,
      defaultLanguage: 'ar',
      description: null,
      contactPhone: null,
      contactEmail: null,
      contactAddress: null,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )

/** A page load: the app makes one QueryClient, in memory, per load. */
function load() {
  const client = new QueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return renderHook(() => usePublicStore('runx'), { wrapper })
}

describe('usePublicStore (specs/012-release-candidate FR-013)', () => {
  it('asks the API again on the next page load, so a changed identity shows', async () => {
    const fetch = vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve(answer('Old name')))
      .mockImplementationOnce(() => Promise.resolve(answer('New name')))
    vi.stubGlobal('fetch', fetch)

    const first = load()
    await waitFor(() => expect(first.result.current.data?.name).toBe('Old name'))
    first.unmount()

    // The 5-minute staleTime lives in memory only: nothing persists the cache.
    const reload = load()
    await waitFor(() => expect(reload.result.current.data?.name).toBe('New name'))
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
