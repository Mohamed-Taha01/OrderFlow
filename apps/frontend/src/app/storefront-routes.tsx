import { Route, Routes } from 'react-router'
import { StorefrontLayout } from '@/app/layouts/storefront-layout'
import { HomePage } from '@/features/storefront/catalog/home-page'
import { ProductPage } from '@/features/storefront/catalog/product-page'
import { PageNotFound } from '@/features/storefront/catalog/components/status-views'
import { usePublicStore } from '@/features/storefront/store/api'

/** The product page also names the store in the tab title. */
function Product({ slug, home }: { slug: string; home: string }) {
  const store = usePublicStore(slug)
  return <ProductPage slug={slug} home={home} storeName={store.data?.name} />
}

/**
 * The customer storefront at `{slug}.orderflow.com`, or `/s/{slug}` locally
 * (specs/004-storefront research.md R13). The slug only picks the store to
 * show (FR-003). Under the base path: `/` the grid, `/p/:productId` a
 * product, anything else "page not found".
 */
export default function StorefrontRoutes({ slug, basePath }: { slug: string; basePath: string }) {
  const prefix = basePath === '/' ? '' : basePath
  const home = prefix || '/'
  return (
    <StorefrontLayout slug={slug} home={home}>
      <Routes>
        <Route path={`${prefix}/`} element={<HomePage slug={slug} />} />
        <Route path={`${prefix}/p/:productId`} element={<Product slug={slug} home={home} />} />
        <Route path="*" element={<PageNotFound home={home} />} />
      </Routes>
    </StorefrontLayout>
  )
}
