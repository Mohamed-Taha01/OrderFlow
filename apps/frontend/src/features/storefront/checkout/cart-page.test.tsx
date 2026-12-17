import type { CartQuote } from '@orderflow/shared'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCartStore } from '@/stores/cart-store'
import { renderPage } from '@/test/render'
import { CartPage } from './cart-page'
import { answerCheckout, fillCart, quote, quoteLine, sent, SLUG } from './test-support'

afterEach(() => {
  vi.unstubAllGlobals()
  useCartStore.setState({ carts: {} })
})

/** Prices whatever the cart sends at 250 a piece, so a quantity change shows in the totals. */
const priceAt250 = (body: unknown): { body: CartQuote } => {
  const lines = (body as { lines: { variantId: string; quantity: number }[] }).lines
  const subtotal = lines.reduce((sum, line) => sum + line.quantity * 250, 0)
  return {
    body: quote({
      lines: lines.map((line) => quoteLine({ variantId: line.variantId, quantity: line.quantity, lineTotal: `${line.quantity * 250}.00` })),
      subtotal: `${subtotal}.00`,
      total: `${subtotal + 50}.00`,
    }),
  }
}

function open(locale: 'ar' | 'en' = 'ar') {
  fillCart()
  renderPage(<CartPage slug={SLUG} home="/" />, { path: '/cart', locale })
}

describe('CartPage', () => {
  it('shows the lines and the totals the store priced, in Arabic', async () => {
    const fetch = answerCheckout({ cart: priceAt250 })
    open()
    expect(await screen.findByRole('link', { name: 'قميص كتان' })).toHaveAttribute('href', '/p/p1')
    expect(screen.getByText('M')).toBeInTheDocument()
    expect(screen.getByText('أسود')).toBeInTheDocument()
    const summary = screen.getByTestId('order-summary')
    expect(within(summary).getByText('المجموع الفرعي')).toBeInTheDocument()
    expect(screen.getByTestId('total')).toHaveTextContent('٥٥٠')
    expect(screen.getByRole('link', { name: 'إتمام الطلب' })).toHaveAttribute('href', '/checkout')
    // Only ids and quantities leave the browser.
    expect(sent(fetch, 'cart')).toEqual([{ lines: [{ variantId: 'v1', quantity: 2 }] }])
  })

  it('marks a line the store cannot sell, and keeps checkout closed', async () => {
    answerCheckout({
      cart: () => ({
        body: quote({
          lines: [quoteLine({ stock: { state: 'low', left: 1 }, problem: 'not_enough', lineTotal: null })],
          ready: false,
        }),
      }),
    })
    open()
    expect(await screen.findByText('المتاح ١ قطع فقط، قلّل الكمية')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'إتمام الطلب' })).toBeDisabled()
    expect(screen.getByText('عدّل السلة لتتمكن من إتمام الطلب')).toBeInTheDocument()
  })

  it('names a line that is gone and lets the customer remove it', async () => {
    answerCheckout({
      cart: () => ({
        body: quote({
          lines: [quoteLine({ productId: null, name: null, size: null, color: null, unitPrice: null, lineTotal: null, stock: null, problem: 'unavailable' })],
          subtotal: '0.00',
          total: '50.00',
          ready: false,
        }),
      }),
    })
    open()
    expect(await screen.findByText('منتج لم يعد متاحًا')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'الكمية' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'حذف منتج لم يعد متاحًا' }))
    expect(await screen.findByText('سلتك فارغة')).toBeInTheDocument()
  })

  it('prices the cart again when a quantity changes', async () => {
    const fetch = answerCheckout({ cart: priceAt250 })
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'زيادة الكمية' }))
    await waitFor(() => expect(screen.getByTestId('total')).toHaveTextContent('٨٠٠'))
    expect(useCartStore.getState().carts[SLUG]?.lines[0]?.quantity).toBe(3)
    expect(sent(fetch, 'cart').at(-1)).toEqual({ lines: [{ variantId: 'v1', quantity: 3 }] })
  })

  it('stops the stepper at 10', async () => {
    answerCheckout({
      cart: () => ({ body: quote({ lines: [quoteLine({ quantity: 10, lineTotal: '2500.00' })] }) }),
    })
    open()
    expect(await screen.findByRole('button', { name: 'زيادة الكمية' })).toBeDisabled()
  })

  it('stops the stepper at the number shown for a low pair', async () => {
    answerCheckout({
      cart: () => ({ body: quote({ lines: [quoteLine({ stock: { state: 'low', left: 2 } })] }) }),
    })
    open()
    expect(await screen.findByRole('button', { name: 'زيادة الكمية' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'تقليل الكمية' })).toBeEnabled()
  })

  it('shows an empty cart with a way back to the store', async () => {
    const fetch = answerCheckout({})
    renderPage(<CartPage slug={SLUG} home="/" />, { path: '/cart' })
    expect(await screen.findByText('سلتك فارغة')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'تصفح المنتجات' })).toHaveAttribute('href', '/')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('reads in English with English amounts, and sets no direction of its own', async () => {
    answerCheckout({ cart: priceAt250 })
    fillCart()
    const { container } = renderPage(<CartPage slug={SLUG} home="/" />, { path: '/cart', locale: 'en' })
    expect(await screen.findByRole('heading', { name: 'Shopping cart' })).toBeInTheDocument()
    expect(screen.getByText('Subtotal')).toBeInTheDocument()
    expect(screen.getByTestId('total')).toHaveTextContent('550.00')
    expect(screen.getByRole('link', { name: 'Checkout' })).toBeInTheDocument()
    expect(container.querySelector('[dir]')).toBeNull()
  })
})
