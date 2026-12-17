import { vi } from 'vitest'

/**
 * Answers `fetch` by path for the storefront tests: each entry maps a path
 * (after `/api`, query included) to a status and body. Anything else is 404.
 */
export function answerByPath(routes: Record<string, { status?: number; body: unknown }>) {
  const fetch = vi.fn().mockImplementation((input: string) => {
    const path = String(input).replace(/^\/api/, '')
    const match = routes[path]
    return Promise.resolve(
      new Response(JSON.stringify(match ? match.body : { code: 'not_found' }), {
        status: match ? (match.status ?? 200) : 404,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}
