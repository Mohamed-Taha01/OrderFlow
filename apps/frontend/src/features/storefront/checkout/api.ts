import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import type { CartQuote, CheckoutInput, OrderConfirmation } from '@orderflow/shared'
import { api } from '@/lib/api'
import type { CartLine } from '@/stores/cart-store'

/**
 * The cart quote and the order send (specs/005-storefront-checkout
 * contracts/http-api.md). Prices, availability, and totals come only from
 * the quote; the browser never computes them (research.md R3).
 */

const base = (slug: string) => `/public/stores/${encodeURIComponent(slug)}`

/** The quote's identity is the store and the lines as they are now. */
const quoteLines = (lines: readonly CartLine[]) => lines.map(({ variantId, quantity }) => ({ variantId, quantity }))

export const checkoutKeys = {
  quote: (slug: string, lines: readonly CartLine[]) => ['storefront', slug, 'cart', quoteLines(lines)] as const,
}

/** Prices the cart at each open and each change. Disabled for an empty cart. */
export function useCartQuote(slug: string, lines: readonly CartLine[]) {
  return useQuery({
    queryKey: checkoutKeys.quote(slug, lines),
    queryFn: () => api.post<CartQuote>(`${base(slug)}/cart`, { lines: quoteLines(lines) }),
    enabled: lines.length > 0,
    staleTime: 0,
    placeholderData: keepPreviousData,
  })
}

/** Sends the order. 201 is a new order; 200 is the one this checkout key already made. */
export function usePlaceOrder(slug: string) {
  return useMutation({
    mutationFn: (body: CheckoutInput) => api.post<OrderConfirmation>(`${base(slug)}/orders`, body),
  })
}
