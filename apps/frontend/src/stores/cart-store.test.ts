import { beforeEach, describe, expect, it } from 'vitest'
import { sanitizeCarts, useCartStore } from './cart-store'

const id = (n: number) => `7c1e4d2a-0000-4000-8000-${String(n).padStart(12, '0')}`
const line = (n: number, quantity = 1) => ({ variantId: id(n), productId: `p${n}`, quantity })
const lines = (slug: string) => useCartStore.getState().carts[slug]?.lines ?? []

describe('cart store', () => {
  beforeEach(() => {
    localStorage.clear()
    useCartStore.setState({ carts: {} })
  })

  it('keeps each store’s cart apart', () => {
    useCartStore.getState().add('runx', line(1, 2))
    expect(lines('runx')).toEqual([line(1, 2)])
    expect(lines('other')).toEqual([])
  })

  it('adds to the line of a pair already in the cart, up to 10', () => {
    const { add } = useCartStore.getState()
    add('runx', line(1, 2))
    add('runx', line(1, 3))
    expect(lines('runx')).toEqual([line(1, 5)])
    add('runx', line(1, 9))
    expect(lines('runx')[0].quantity).toBe(10)
  })

  it('refuses a 21st line but still adds to an existing one', () => {
    const { add } = useCartStore.getState()
    for (let n = 1; n <= 20; n += 1) expect(add('runx', line(n))).toBe(true)
    expect(add('runx', line(21))).toBe(false)
    expect(add('runx', line(1))).toBe(true)
    expect(lines('runx')).toHaveLength(20)
  })

  it('changes a quantity within 1–10 and removes a line', () => {
    const { add, setQuantity, remove } = useCartStore.getState()
    add('runx', line(1))
    add('runx', line(2))
    setQuantity('runx', id(1), 0)
    expect(lines('runx')[0].quantity).toBe(1)
    setQuantity('runx', id(1), 14)
    expect(lines('runx')[0].quantity).toBe(10)
    remove('runx', id(2))
    expect(lines('runx').map((l) => l.variantId)).toEqual([id(1)])
  })

  it('keeps one checkout key until the cart is cleared', () => {
    const { add, ensureCheckoutKey, clear } = useCartStore.getState()
    add('runx', line(1))
    const key = ensureCheckoutKey('runx')
    expect(useCartStore.getState().ensureCheckoutKey('runx')).toBe(key)
    clear('runx')
    expect(lines('runx')).toEqual([])
    expect(useCartStore.getState().ensureCheckoutKey('runx')).not.toBe(key)
  })

  it('saves the cart on the device', () => {
    useCartStore.getState().add('runx', line(1, 2))
    const saved = JSON.parse(localStorage.getItem('orderflow-cart') ?? '{}').state
    expect(saved).toEqual({ carts: { runx: { lines: [line(1, 2)] } } })
  })

  it('reads back a damaged saved cart without breaking it', async () => {
    localStorage.setItem(
      'orderflow-cart',
      JSON.stringify({
        version: 1,
        state: {
          carts: {
            runx: {
              lines: [line(1, 2), { variantId: 'not-an-id', productId: 'p', quantity: 1 }, line(2, 0), line(3, 11), line(1, 1), null],
              checkoutKey: 'nope',
            },
            broken: 'x',
          },
        },
      }),
    )
    await useCartStore.persist.rehydrate()
    expect(useCartStore.getState().carts).toEqual({ runx: { lines: [line(1, 3)] } })
  })

  it('keeps at most 20 saved lines', () => {
    const saved = { runx: { lines: Array.from({ length: 25 }, (_, i) => line(i + 1)) } }
    expect(sanitizeCarts(saved).runx.lines).toHaveLength(20)
  })
})
