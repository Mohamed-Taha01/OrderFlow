import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { vi } from 'vitest'
import { AppProviders } from '@/app/providers'
import { queryClient } from '@/lib/query-client'
import { useUiStore, type Locale } from '@/stores/ui-store'

/**
 * Renders one page at `path` with the app's providers, in `locale`. `route`
 * is the pattern it is mounted at, for a page that reads params (`/products/:id`).
 */
export function renderPage(
  ui: ReactElement,
  {
    path = '/',
    locale = 'ar' as Locale,
    route,
    state,
  }: { path?: string; locale?: Locale; route?: string; state?: unknown } = {},
) {
  localStorage.clear()
  queryClient.clear()
  useUiStore.setState({ locale, adminLocale: locale, storefrontLocale: {} })
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={[{ pathname: path.split('?')[0], search: path.includes('?') ? `?${path.split('?')[1]}` : '', state }]}>
        <Routes>
          <Route path={route ?? path.split('?')[0]} element={ui} />
          <Route path="*" element={<p>navigated</p>} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  )
}

/** Makes every `fetch` answer with `status` and `body`, and returns the mock. */
export function answerFetch(status: number, body?: unknown) {
  const fetch = vi.fn().mockImplementation(() =>
    Promise.resolve(
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}
