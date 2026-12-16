import { Route, Routes } from 'react-router'
import { StorePage } from '@/features/storefront/store/store-page'

/**
 * The customer storefront at `{slug}.orderflow.com`, or `/s/{slug}` locally
 * (research.md R8). The slug only picks the store to show (FR-026).
 */
export default function StorefrontRoutes({ slug, basePath }: { slug: string; basePath: string }) {
  return (
    <Routes>
      <Route path={`${basePath === '/' ? '' : basePath}/*`} element={<StorePage slug={slug} />} />
    </Routes>
  )
}
