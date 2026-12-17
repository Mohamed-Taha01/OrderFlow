import { CART_MAX_LINES, isUuid, LINE_MAX_QUANTITY } from '@orderflow/shared'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * The customer's cart on this device, one per store (specs/005-storefront-checkout
 * research.md R3, data-model.md § Client-only state). It holds which pairs and
 * how many, never a price, a name, or availability: those come from the
 * API's quote each time the cart opens. `productId` only links back to the
 * product page.
 */
export interface CartLine {
  variantId: string
  productId: string
  quantity: number
}

interface StoreCart {
  lines: CartLine[]
  /** One per checkout, spent only by a created order (research.md R6). */
  checkoutKey?: string
}

type CartState = {
  carts: Record<string, StoreCart>
  /** Adds a pair, or adds to its line. False when the cart already holds 20 other lines. */
  add: (slug: string, line: CartLine) => boolean
  setQuantity: (slug: string, variantId: string, quantity: number) => void
  remove: (slug: string, variantId: string) => void
  /** After an order: the cart and its checkout key are gone. */
  clear: (slug: string) => void
  /** The key for this cart's next send, made once and kept until `clear`. */
  ensureCheckoutKey: (slug: string) => string
}

const clamp = (quantity: number) => Math.min(LINE_MAX_QUANTITY, Math.max(1, Math.trunc(quantity)))

function cartOf(carts: Record<string, StoreCart>, slug: string): StoreCart {
  return carts[slug] ?? { lines: [] }
}

/** A saved line the API would refuse is dropped, so one bad entry never breaks the whole quote. */
function validLine(line: unknown): line is CartLine {
  if (!line || typeof line !== 'object') return false
  const { variantId, productId, quantity } = line as Partial<CartLine>
  return (
    isUuid(variantId) &&
    typeof productId === 'string' &&
    Number.isInteger(quantity) &&
    (quantity as number) >= 1 &&
    (quantity as number) <= LINE_MAX_QUANTITY
  )
}

/** Cleans what was saved on the device: bad lines dropped, duplicates merged, 20 lines at most. */
export function sanitizeCarts(saved: unknown): Record<string, StoreCart> {
  if (!saved || typeof saved !== 'object') return {}
  const out: Record<string, StoreCart> = {}
  for (const [slug, cart] of Object.entries(saved as Record<string, unknown>)) {
    if (!cart || typeof cart !== 'object') continue
    const { lines, checkoutKey } = cart as { lines?: unknown; checkoutKey?: unknown }
    const kept: CartLine[] = []
    for (const line of Array.isArray(lines) ? lines.filter(validLine) : []) {
      const existing = kept.find((entry) => entry.variantId === line.variantId)
      if (existing) existing.quantity = clamp(existing.quantity + line.quantity)
      else if (kept.length < CART_MAX_LINES) kept.push({ ...line })
    }
    out[slug] = isUuid(checkoutKey) ? { lines: kept, checkoutKey } : { lines: kept }
  }
  return out
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      carts: {},
      add: (slug, line) => {
        const cart = cartOf(get().carts, slug)
        const existing = cart.lines.find((entry) => entry.variantId === line.variantId)
        if (!existing && cart.lines.length >= CART_MAX_LINES) return false
        const lines = existing
          ? cart.lines.map((entry) =>
              entry.variantId === line.variantId ? { ...entry, quantity: clamp(entry.quantity + line.quantity) } : entry,
            )
          : [...cart.lines, { ...line, quantity: clamp(line.quantity) }]
        set((state) => ({ carts: { ...state.carts, [slug]: { ...cart, lines } } }))
        return true
      },
      setQuantity: (slug, variantId, quantity) =>
        set((state) => {
          const cart = cartOf(state.carts, slug)
          const lines = cart.lines.map((line) => (line.variantId === variantId ? { ...line, quantity: clamp(quantity) } : line))
          return { carts: { ...state.carts, [slug]: { ...cart, lines } } }
        }),
      remove: (slug, variantId) =>
        set((state) => {
          const cart = cartOf(state.carts, slug)
          const lines = cart.lines.filter((line) => line.variantId !== variantId)
          return { carts: { ...state.carts, [slug]: { ...cart, lines } } }
        }),
      clear: (slug) =>
        set((state) => {
          const carts = { ...state.carts }
          delete carts[slug]
          return { carts }
        }),
      ensureCheckoutKey: (slug) => {
        const cart = cartOf(get().carts, slug)
        if (cart.checkoutKey) return cart.checkoutKey
        const checkoutKey = crypto.randomUUID()
        set((state) => ({ carts: { ...state.carts, [slug]: { ...cart, checkoutKey } } }))
        return checkoutKey
      },
    }),
    {
      name: 'orderflow-cart',
      version: 1,
      partialize: (state) => ({ carts: state.carts }),
      merge: (persisted, current) => ({
        ...current,
        carts: sanitizeCarts((persisted as { carts?: unknown } | undefined)?.carts),
      }),
    },
  ),
)

const NO_LINES: CartLine[] = []

/** The store's cart lines, for a component. */
export function useCartLines(slug: string): CartLine[] {
  return useCartStore((state) => state.carts[slug]?.lines ?? NO_LINES)
}

/** How many pieces the store's cart holds: the header count (quickstart step 1). */
export function useCartCount(slug: string): number {
  return useCartStore((state) => (state.carts[slug]?.lines ?? NO_LINES).reduce((sum, line) => sum + line.quantity, 0))
}
