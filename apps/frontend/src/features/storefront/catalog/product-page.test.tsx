import type { StorefrontProduct, StorefrontVariant } from '@orderflow/shared'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCartStore } from '@/stores/cart-store'
import { renderPage } from '@/test/render'
import { ProductPage } from './product-page'
import { answerByPath } from './test-api'

beforeEach(() => useCartStore.setState({ carts: {} }))
afterEach(() => vi.unstubAllGlobals())

const v = (id: string, size: string | null, color: string | null, extra: Partial<StorefrontVariant> = {}): StorefrontVariant => ({
  id,
  size,
  color,
  price: '250.00',
  stock: { state: 'in_stock' },
  ...extra,
})

/** S and M in black and white: black M has 2 left, white S is sold out, white M has its own price. */
const shirt: StorefrontProduct = {
  id: 'p1',
  name: 'قميص كتان',
  description: 'كتان طبيعي\nمقاسات واسعة',
  categoryId: null,
  sizes: ['S', 'M'],
  colors: ['أسود', 'أبيض'],
  variants: [
    v('bs', 'S', 'أسود'),
    v('bm', 'M', 'أسود', { stock: { state: 'low', left: 2 } }),
    v('ws', 'S', 'أبيض', { stock: { state: 'sold_out' } }),
    v('wm', 'M', 'أبيض', { price: '300.00' }),
  ],
  images: [
    { id: 'g', url: '/general.jpg', color: null },
    { id: 'b', url: '/black.jpg', color: 'أسود' },
  ],
  soldOut: false,
}

function open(product: StorefrontProduct | null, path = '/p/p1', locale: 'ar' | 'en' = 'ar') {
  answerByPath(product ? { '/public/stores/runx/products/p1': { body: product } } : {})
  renderPage(<ProductPage slug="runx" home="/" />, { path, route: '/p/:productId', locale })
}

const mainPhoto = () => screen.getAllByRole('img', { name: 'قميص كتان' })[0]

describe('ProductPage', () => {
  it('starts with the general photos, a starting price, and a prompt to choose', async () => {
    open(shirt)
    expect(await screen.findByRole('heading', { name: 'قميص كتان' })).toBeInTheDocument()
    expect(mainPhoto()).toHaveAttribute('src', '/general.jpg')
    expect(screen.getByTestId('price')).toHaveTextContent('يبدأ من')
    expect(screen.getByText('اختر المقاس واللون لمعرفة التوفر')).toBeInTheDocument()
    // Nothing to add until a pair is chosen.
    expect(screen.queryByRole('button', { name: 'أضف إلى السلة' })).not.toBeInTheDocument()
  })

  it('shows the black photos for black, and "only 2 left" for black M', async () => {
    open(shirt)
    await userEvent.click(await screen.findByRole('button', { name: 'أسود' }))
    expect(mainPhoto()).toHaveAttribute('src', '/black.jpg')
    await userEvent.click(screen.getByRole('button', { name: 'M' }))
    expect(screen.getByText('آخر ٢ قطع')).toBeInTheDocument()
    expect(screen.getByTestId('price')).not.toHaveTextContent('يبدأ من')
  })

  it('shows the general photos for a color with none of its own', async () => {
    open(shirt)
    await userEvent.click(await screen.findByRole('button', { name: 'أبيض' }))
    expect(mainPhoto()).toHaveAttribute('src', '/general.jpg')
  })

  it('does not let a sold-out pair be chosen', async () => {
    open(shirt, '/p/p1?color=%D8%A3%D8%A8%D9%8A%D8%B6')
    const small = await screen.findByRole('button', { name: /^S/ })
    expect(small).toBeDisabled()
    expect(small).toHaveAccessibleName('S (غير متوفر)')
  })

  it("shows the chosen pair's own price, and 'in stock' with no number", async () => {
    open(shirt, '/p/p1?color=%D8%A3%D8%A8%D9%8A%D8%B6&size=M')
    expect(await screen.findByText('متوفر')).toBeInTheDocument()
    expect(screen.getByTestId('price')).toHaveTextContent('٣٠٠')
  })

  it('opens a shared address with its pair chosen', async () => {
    open(shirt, '/p/p1?color=%D8%A3%D8%B3%D9%88%D8%AF&size=M')
    expect(await screen.findByText('آخر ٢ قطع')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'أسود' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('needs no choice for a product with one variant, and says when it is sold out', async () => {
    open({
      ...shirt,
      sizes: [],
      colors: [],
      variants: [v('only', null, null, { stock: { state: 'sold_out' } })],
      images: [],
      soldOut: true,
    })
    expect(await screen.findByText('غير متوفر')).toBeInTheDocument()
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
    expect(screen.getByLabelText('لا توجد صورة')).toBeInTheDocument()
  })

  it('shows "product not found" with a way back to the store', async () => {
    open(null)
    expect(await screen.findByText('المنتج غير موجود أو لم يعد متاحًا')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'العودة إلى المتجر' })).toHaveAttribute('href', '/')
  })

  it('reads in English, left to right, keeping the product text as typed', async () => {
    open(shirt, '/p/p1?color=%D8%A3%D8%B3%D9%88%D8%AF&size=M', 'en')
    expect(await screen.findByText('Only 2 left')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'قميص كتان' })).toBeInTheDocument()
    expect(screen.getByText('Size')).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
  })

  describe('add to cart', () => {
    const lines = () => useCartStore.getState().carts.runx?.lines ?? []

    it('puts the chosen pair and quantity in the cart, with a link to it', async () => {
      open(shirt, '/p/p1?color=%D8%A3%D8%A8%D9%8A%D8%B6&size=M')
      await userEvent.click(await screen.findByRole('button', { name: 'زيادة الكمية' }))
      await userEvent.click(screen.getByRole('button', { name: 'أضف إلى السلة' }))
      expect(lines()).toEqual([{ variantId: 'wm', productId: 'p1', quantity: 2 }])
      expect(screen.getByText('تمت الإضافة إلى السلة')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'عرض السلة' })).toHaveAttribute('href', '/cart')
    })

    it('merges a second add of the same pair', async () => {
      open(shirt, '/p/p1?color=%D8%A3%D8%A8%D9%8A%D8%B6&size=M')
      const add = await screen.findByRole('button', { name: 'أضف إلى السلة' })
      await userEvent.click(add)
      await userEvent.click(add)
      expect(lines()).toEqual([{ variantId: 'wm', productId: 'p1', quantity: 2 }])
    })

    it('caps the quantity at the number shown for a low pair', async () => {
      open(shirt, '/p/p1?color=%D8%A3%D8%B3%D9%88%D8%AF&size=M')
      const more = await screen.findByRole('button', { name: 'زيادة الكمية' })
      await userEvent.click(more)
      expect(more).toBeDisabled()
    })

    it('offers no add for a sold-out pair', async () => {
      open({
        ...shirt,
        sizes: [],
        colors: [],
        variants: [v('only', null, null, { stock: { state: 'sold_out' } })],
        soldOut: true,
      })
      expect(await screen.findByText('غير متوفر')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'أضف إلى السلة' })).not.toBeInTheDocument()
      expect(lines()).toEqual([])
    })
  })
})
