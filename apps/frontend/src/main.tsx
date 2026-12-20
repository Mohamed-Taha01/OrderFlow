import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AppProviders } from '@/app/providers'
import { AppRouter } from '@/app/router'
import './index.css'

const root = document.getElementById('root')
if (!root) {
  throw new Error('Root element is missing')
}

createRoot(root).render(
  <StrictMode>
    <AppProviders>
      <AppRouter />
    </AppProviders>
  </StrictMode>,
)

// Sentry loads after the first render, in its own chunk, so the storefront's
// first load does not carry it (specs/012-release-candidate R15). With no DSN
// it is not downloaded at all.
if (import.meta.env.VITE_SENTRY_DSN) {
  void import('@/lib/sentry').then(({ initSentry }) => initSentry())
}
