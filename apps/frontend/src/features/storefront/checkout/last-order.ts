import type { OrderConfirmation } from '@orderflow/shared'

/**
 * The device's receipt of its last order in a store (specs/005-storefront-checkout
 * research.md R11). Written once from the API's answer and never refetched:
 * there is no way to read an order back before week-10 tracking. It holds the
 * number and the summary only: no name, phone, or address.
 */

const key = (slug: string) => `orderflow-last-order:${slug}`

export function saveLastOrder(slug: string, confirmation: OrderConfirmation): void {
  try {
    localStorage.setItem(key(slug), JSON.stringify(confirmation))
  } catch {
    // Storage full or blocked: the page still shows the answer it has.
  }
}

/** The saved confirmation, or null when there is none or it is not readable. */
export function readLastOrder(slug: string): OrderConfirmation | null {
  try {
    const raw = localStorage.getItem(key(slug))
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<OrderConfirmation>
    if (typeof value?.orderNumber !== 'string' || !Array.isArray(value.lines) || typeof value.total !== 'string') {
      return null
    }
    return value as OrderConfirmation
  } catch {
    return null
  }
}
