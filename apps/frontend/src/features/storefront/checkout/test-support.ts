import type { CartQuote, CartQuoteLine, OrderConfirmation } from '@orderflow/shared'
import { vi } from 'vitest'
import { useCartStore, type CartLine } from '@/stores/cart-store'

/** Fixtures and a `fetch` stand-in for the cart, checkout, and confirmation tests. */

export const SLUG = 'runx'
export const KEY = '0b9a6c3e-1f2d-4c5b-8a7e-123456789abc'

export const quoteLine = (extra: Partial<CartQuoteLine> = {}): CartQuoteLine => ({
  variantId: 'v1',
  productId: 'p1',
  name: 'قميص كتان',
  size: 'M',
  color: 'أسود',
  imageUrl: null,
  quantity: 2,
  unitPrice: '250.00',
  lineTotal: '500.00',
  stock: { state: 'in_stock' },
  problem: null,
  ...extra,
})

export const quote = (extra: Partial<CartQuote> = {}): CartQuote => ({
  lines: [quoteLine()],
  subtotal: '500.00',
  shippingFee: '50.00',
  total: '550.00',
  ready: true,
  ...extra,
})

export const confirmation = (extra: Partial<OrderConfirmation> = {}): OrderConfirmation => ({
  orderNumber: 'RUNX-2612-0001',
  createdAt: '2026-12-17T10:00:00.000Z',
  lines: [{ name: 'قميص كتان', size: 'M', color: 'أسود', quantity: 2, unitPrice: '250.00', lineTotal: '500.00' }],
  subtotal: '500.00',
  shippingFee: '50.00',
  total: '550.00',
  paymentMethod: 'Cod',
  ...extra,
})

/** Puts `lines` in the runx cart, with a fixed checkout key. Call before rendering: the checkout page leaves an empty cart at once. */
export function fillCart(lines: CartLine[] = [{ variantId: 'v1', productId: 'p1', quantity: 2 }]) {
  useCartStore.setState({ carts: { [SLUG]: { lines, checkoutKey: KEY } } })
}

type Answer = { status?: number; body?: unknown } | Error
type Handler = (body: unknown) => Answer

/**
 * Answers `POST /cart` and `POST /orders` by handler; each call's parsed body
 * is kept on the mock. A handler may return an Error to fail like a network.
 */
export function answerCheckout(handlers: { cart?: Handler; orders?: Handler }) {
  const fetch = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
    const path = String(input).replace(/^\/api\/public\/stores\/[^/]+\//, '')
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    const handler = handlers[path as 'cart' | 'orders']
    const answer: Answer = handler ? handler(body) : { status: 404, body: { code: 'not_found' } }
    if (answer instanceof Error) return Promise.reject(answer)
    return Promise.resolve(
      new Response(JSON.stringify(answer.body ?? null), {
        status: answer.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** The parsed bodies sent to one path. */
export function sent(fetch: ReturnType<typeof vi.fn>, path: 'cart' | 'orders'): unknown[] {
  return fetch.mock.calls
    .filter(([input]) => String(input).endsWith(`/${path}`))
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)))
}
