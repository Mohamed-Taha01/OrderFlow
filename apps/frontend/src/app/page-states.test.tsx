import { PERMISSION_KEYS } from '@orderflow/shared'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InProgressPage } from '@/features/admin/fulfillment/in-progress-page'
import { PreparationPage } from '@/features/admin/fulfillment/preparation-page'
import { ReadyListPage } from '@/features/admin/fulfillment/ready-list-page'
import { MembersPage } from '@/features/admin/members/members-page'
import { CategoriesPage } from '@/features/admin/products/categories-page'
import { LowStockPage } from '@/features/admin/products/low-stock-page'
import { ProductDetailPage } from '@/features/admin/products/product-detail-page'
import { ProductsPage } from '@/features/admin/products/products-page'
import { ShippingPage } from '@/features/admin/shipments/shipping-page'
import { HomePage } from '@/features/storefront/catalog/home-page'
import { ProductPage } from '@/features/storefront/catalog/product-page'
import { CartPage } from '@/features/storefront/checkout/cart-page'
import { useCartStore } from '@/stores/cart-store'
import { answerFetch, renderPage } from '@/test/render'

/**
 * specs/012-release-candidate T041 (R17, plan.md §21): every page that reads
 * a query and had no loading or error test shows a loading state, then an
 * error with a retry that asks the API again. The pages that already test
 * both states (dashboard, orders, order detail, order form, settings,
 * checkout, tracking) keep their own tests.
 */

afterEach(() => {
  vi.unstubAllGlobals()
  useCartStore.setState({ carts: {} })
})

const ID = '00000000-0000-4000-8000-0000000000aa'
const VARIANT = '00000000-0000-4000-8000-0000000000bb'

interface Case {
  name: string
  ui: ReactElement
  path?: string
  route?: string
  before?: () => void
}

const cases: Case[] = [
  { name: 'ready list', ui: <ReadyListPage canStart /> },
  { name: 'in preparation', ui: <InProgressPage /> },
  {
    name: 'preparation',
    ui: <PreparationPage me={ID} permissions={PERMISSION_KEYS} />,
    path: `/fulfillment/orders/${ID}`,
    route: '/fulfillment/orders/:id',
  },
  {
    name: 'shipping',
    ui: <ShippingPage permissions={PERMISSION_KEYS} />,
    path: `/shipments/orders/${ID}`,
    route: '/shipments/orders/:id',
  },
  { name: 'products', ui: <ProductsPage canManage /> },
  {
    name: 'product detail',
    ui: <ProductDetailPage permissions={{ canManage: true, canReceive: true, canAdjust: true }} />,
    path: `/products/${ID}`,
    route: '/products/:id',
  },
  { name: 'categories', ui: <CategoriesPage canManage /> },
  { name: 'low stock', ui: <LowStockPage /> },
  { name: 'members', ui: <MembersPage /> },
  { name: 'storefront home', ui: <HomePage slug="runx" storeName="RunX" /> },
  {
    name: 'storefront product',
    ui: <ProductPage slug="runx" home="/s/runx" />,
    path: `/p/${ID}`,
    route: '/p/:productId',
  },
  {
    name: 'cart',
    ui: <CartPage slug="runx" home="/s/runx" />,
    before: () =>
      useCartStore.setState({
        carts: { runx: { lines: [{ variantId: VARIANT, productId: ID, quantity: 1 }] } },
      }),
  },
]

describe('loading and error states (T041)', () => {
  it.each(cases.map((c) => [c.name, c] as const))(
    '%s shows a loading state, then an error with a retry that asks again',
    async (_name, { ui, path, route, before }) => {
      before?.()
      const fetch = answerFetch(500, { code: 'internal' })
      const { container } = renderPage(ui, { locale: 'en', path, route })

      expect(
        screen.queryAllByRole('status').length + container.querySelectorAll('[aria-busy="true"]').length,
      ).toBeGreaterThan(0)

      const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 4000 })
      expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)
      const calls = fetch.mock.calls.length
      await userEvent.click(retry)
      await waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(calls))
    },
    10_000,
  )
})
