import { lazy, type ReactNode, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import { PageLoading } from '@/components/page-state'
import { StorefrontLayout } from '@/app/layouts/storefront-layout'
import { HomePage } from '@/features/storefront/catalog/home-page'
import { ProductPage } from '@/features/storefront/catalog/product-page'
import { PageNotFound } from '@/features/storefront/catalog/components/status-views'
import { usePublicStore } from '@/features/storefront/store/api'

// The cart, checkout, and confirmation load when first opened
// (specs/005-storefront-checkout research.md R13).
const CartPage = lazy(() => import('@/features/storefront/checkout/cart-page').then((m) => ({ default: m.CartPage })))
const CheckoutPage = lazy(() =>
  import('@/features/storefront/checkout/checkout-page').then((m) => ({ default: m.CheckoutPage })),
)
const OrderPlacedPage = lazy(() =>
  import('@/features/storefront/checkout/order-placed-page').then((m) => ({ default: m.OrderPlacedPage })),
)
// Order tracking (specs/010-shipping-tracking).
const TrackingPage = lazy(() =>
  import('@/features/storefront/tracking/tracking-page').then((m) => ({ default: m.TrackingPage })),
)

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageLoading />}>{children}</Suspense>
}

/** The home banner shows the store's name. */
function Home({ slug }: { slug: string }) {
  const store = usePublicStore(slug)
  return <HomePage slug={slug} storeName={store.data?.name} />
}

/** The product page also names the store in the tab title. */
function Product({ slug, home }: { slug: string; home: string }) {
  const store = usePublicStore(slug)
  return <ProductPage slug={slug} home={home} storeName={store.data?.name} />
}

/**
 * The customer storefront at `{slug}.orderflow.com`, or `/s/{slug}` locally
 * (specs/004-storefront research.md R13). The slug only picks the store to
 * show (FR-003). Under the base path: `/` the grid, `/p/:productId` a
 * product, `/cart`, `/checkout`, and `/order-placed` the checkout
 * (specs/005-storefront-checkout), `/track` order tracking
 * (specs/010-shipping-tracking), anything else "page not found".
 */
export default function StorefrontRoutes({ slug, basePath }: { slug: string; basePath: string }) {
  const prefix = basePath === '/' ? '' : basePath
  const home = prefix || '/'
  return (
    <StorefrontLayout slug={slug} home={home}>
      <Routes>
        <Route path={`${prefix}/`} element={<Home slug={slug} />} />
        <Route path={`${prefix}/p/:productId`} element={<Product slug={slug} home={home} />} />
        <Route path={`${prefix}/cart`} element={<Lazy><CartPage slug={slug} home={home} /></Lazy>} />
        <Route path={`${prefix}/checkout`} element={<Lazy><CheckoutPage slug={slug} home={home} /></Lazy>} />
        <Route path={`${prefix}/order-placed`} element={<Lazy><OrderPlacedPage slug={slug} home={home} /></Lazy>} />
        <Route path={`${prefix}/track`} element={<Lazy><TrackingPage slug={slug} home={home} /></Lazy>} />
        <Route path="*" element={<PageNotFound home={home} />} />
      </Routes>
    </StorefrontLayout>
  )
}
