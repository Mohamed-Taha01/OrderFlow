import { lazy, Suspense } from 'react'
import { BrowserRouter } from 'react-router'
import { PageLoading } from '@/components/page-state'
import { currentAddress } from '@/lib/store-address'

const AdminRoutes = lazy(() => import('./admin-routes'))
const StorefrontRoutes = lazy(() => import('./storefront-routes'))

/** Picks the admin or the storefront from the address (research.md R8). */
export function AppRouter() {
  const address = currentAddress()
  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoading />}>
        {address.surface === 'storefront' ? (
          <StorefrontRoutes slug={address.slug} basePath={address.basePath} />
        ) : (
          <AdminRoutes />
        )}
      </Suspense>
    </BrowserRouter>
  )
}
