import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCartStore } from '@/stores/cart-store'
import { renderPage } from '@/test/render'
import { CheckoutPage } from './checkout-page'
import { readLastOrder } from './last-order'
import { answerCheckout, confirmation, fillCart, KEY, quote, quoteLine, sent, SLUG } from './test-support'

afterEach(() => {
  vi.unstubAllGlobals()
  useCartStore.setState({ carts: {} })
})

function open(locale: 'ar' | 'en' = 'ar') {
  fillCart()
  return renderPage(<CheckoutPage slug={SLUG} home="/" />, { path: '/checkout', locale })
}

async function fillForm({ phone = '01012345678' } = {}) {
  await userEvent.type(await screen.findByLabelText('الاسم بالكامل'), 'منى أحمد')
  await userEvent.type(screen.getByLabelText('رقم الموبايل'), phone)
  await userEvent.selectOptions(screen.getByLabelText('المحافظة'), 'Giza')
  await userEvent.type(screen.getByLabelText('المنطقة'), 'الدقي')
  await userEvent.type(screen.getByLabelText('الشارع ورقم العقار'), '12 شارع التحرير')
}

const send = () => userEvent.click(screen.getByRole('button', { name: 'تأكيد الطلب' }))

describe('CheckoutPage', () => {
  it('shows the form in Arabic and the summary from the quote', async () => {
    answerCheckout({ cart: () => ({ body: quote() }) })
    open()
    expect(await screen.findByRole('heading', { name: 'إتمام الطلب' })).toBeInTheDocument()
    const governorate = screen.getByLabelText('المحافظة')
    expect(within(governorate).getByRole('option', { name: 'القاهرة' })).toHaveValue('Cairo')
    expect(screen.getByLabelText('رقم الموبايل')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByTestId('total')).toHaveTextContent('٥٥٠')
    expect(screen.getByText('الدفع عند الاستلام', { selector: 'p' })).toBeInTheDocument()
  })

  it('sends the shown prices, fee, and checkout key, then clears the cart and opens the confirmation', async () => {
    const fetch = answerCheckout({
      cart: () => ({ body: quote() }),
      orders: () => ({ status: 201, body: confirmation() }),
    })
    open()
    await fillForm({ phone: '٠١٠١٢٣٤٥٦٧٨' })
    await send()

    expect(await screen.findByText('navigated')).toBeInTheDocument()
    expect(sent(fetch, 'orders')).toEqual([
      {
        checkoutKey: KEY,
        lines: [{ variantId: 'v1', quantity: 2, unitPrice: '250.00' }],
        shippingFee: '50.00',
        customer: {
          fullName: 'منى أحمد',
          phone: '+201012345678',
          governorate: 'Giza',
          area: 'الدقي',
          street: '12 شارع التحرير',
          landmark: null,
        },
        notes: null,
      },
    ])
    expect(useCartStore.getState().carts[SLUG]).toBeUndefined()
    expect(readLastOrder(SLUG)?.orderNumber).toBe('RUNX-2612-0001')
  })

  it('treats a repeated send answered with 200 exactly like a new order', async () => {
    answerCheckout({
      cart: () => ({ body: quote() }),
      orders: () => ({ status: 200, body: confirmation() }),
    })
    open()
    await fillForm()
    await send()
    expect(await screen.findByText('navigated')).toBeInTheDocument()
    expect(readLastOrder(SLUG)?.orderNumber).toBe('RUNX-2612-0001')
  })

  it('cannot be sent twice while the order is on its way', async () => {
    let finish: (value: { status: number; body: unknown }) => void = () => {}
    const pending = new Promise<{ status: number; body: unknown }>((resolve) => (finish = resolve))
    const fetch = vi.fn().mockImplementation((input: string) =>
      String(input).endsWith('/cart')
        ? Promise.resolve(new Response(JSON.stringify(quote()), { status: 200 }))
        : pending.then(({ status, body }) => new Response(JSON.stringify(body), { status })),
    )
    vi.stubGlobal('fetch', fetch)
    open()
    await fillForm()
    await send()
    const button = await screen.findByRole('button', { name: 'جارٍ إرسال الطلب…' })
    expect(button).toBeDisabled()
    await userEvent.click(button)
    finish({ status: 201, body: confirmation() })
    expect(await screen.findByText('navigated')).toBeInTheDocument()
    expect(fetch.mock.calls.filter(([input]) => String(input).endsWith('/orders'))).toHaveLength(1)
  })

  describe('refusals', () => {
    it('checks required fields and the phone in Arabic before any request', async () => {
      const fetch = answerCheckout({ cart: () => ({ body: quote() }) })
      open()
      await userEvent.type(await screen.findByLabelText('رقم الموبايل'), '0123')
      await send()
      expect(await screen.findByText('رقم الموبايل غير صحيح، اكتب رقمًا مصريًا مثل 01012345678')).toBeInTheDocument()
      expect(screen.getAllByText('هذا الحقل مطلوب').length).toBeGreaterThanOrEqual(3)
      expect(screen.getByLabelText('الاسم بالكامل')).toHaveAttribute('aria-invalid', 'true')
      expect(sent(fetch, 'orders')).toHaveLength(0)
    })

    it("puts the store's field errors on the fields", async () => {
      answerCheckout({
        cart: () => ({ body: quote() }),
        orders: () => ({ status: 400, body: { code: 'invalid_input', fields: { 'customer.phone': 'invalid_phone' } } }),
      })
      open()
      await fillForm()
      await send()
      expect(await screen.findByText('رقم الموبايل غير صحيح، اكتب رقمًا مصريًا مثل 01012345678')).toBeInTheDocument()
      expect(screen.getByLabelText('رقم الموبايل')).toHaveAttribute('aria-invalid', 'true')
    })

    it('shows the new summary and why, keeping what was typed', async () => {
      answerCheckout({
        cart: () => ({ body: quote() }),
        orders: () => ({
          status: 409,
          body: {
            code: 'cart_changed',
            message: 'cart changed',
            reasons: ['price_changed', 'fee_changed'],
            quote: quote({
              lines: [quoteLine({ unitPrice: '300.00', lineTotal: '600.00' })],
              subtotal: '600.00',
              shippingFee: '60.00',
              total: '660.00',
            }),
          },
        }),
      })
      open()
      await fillForm()
      await send()
      expect(await screen.findByText('تغيّر شيء في سلتك')).toBeInTheDocument()
      expect(screen.getByText('تغيّر سعر منتج')).toBeInTheDocument()
      expect(screen.getByText('تغيّرت تكلفة الشحن')).toBeInTheDocument()
      expect(screen.getByTestId('total')).toHaveTextContent('٦٦٠')
      expect(screen.getByLabelText('الاسم بالكامل')).toHaveValue('منى أحمد')
      expect(screen.getByLabelText('المحافظة')).toHaveValue('Giza')
    })

    it('says when this number has sent too many orders', async () => {
      answerCheckout({
        cart: () => ({ body: quote() }),
        orders: () => ({ status: 429, body: { code: 'too_many_orders', message: 'x' } }),
      })
      open()
      await fillForm()
      await send()
      expect(await screen.findByText('تجاوزت عدد الطلبات المسموح من هذا الرقم خلال ساعة. حاول لاحقًا.')).toBeInTheDocument()
    })

    it('says when the address has sent too many requests', async () => {
      answerCheckout({
        cart: () => ({ body: quote() }),
        orders: () => ({ status: 429, body: { code: 'too_many_requests', message: 'x' } }),
      })
      open()
      await fillForm()
      await send()
      expect(await screen.findByText('طلبات كثيرة، حاول بعد قليل')).toBeInTheDocument()
    })

    it('lets the customer send again after a network failure, with the same key and input', async () => {
      let calls = 0
      const fetch = answerCheckout({
        cart: () => ({ body: quote() }),
        orders: () => (++calls === 1 ? new TypeError('Failed to fetch') : { status: 201, body: confirmation() }),
      })
      open()
      await fillForm()
      await send()
      expect(await screen.findByText('تعذّر إرسال الطلب. تحقق من الاتصال وحاول مرة أخرى.')).toBeInTheDocument()
      expect(screen.getByLabelText('الاسم بالكامل')).toHaveValue('منى أحمد')
      await send()
      expect(await screen.findByText('navigated')).toBeInTheDocument()
      const [first, second] = sent(fetch, 'orders') as { checkoutKey: string }[]
      expect(second?.checkoutKey).toBe(first?.checkoutKey)
    })
  })

  it('reads in English, with English governorate names and amounts, and the phone left to right', async () => {
    answerCheckout({ cart: () => ({ body: quote() }) })
    const { container } = open('en')
    expect(await screen.findByRole('heading', { name: 'Checkout' })).toBeInTheDocument()
    expect(within(screen.getByLabelText('Governorate')).getByRole('option', { name: 'Alexandria' })).toBeInTheDocument()
    expect(screen.getByLabelText('Mobile number')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByTestId('total')).toHaveTextContent('550.00')
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }))
    expect((await screen.findAllByText('This field is required')).length).toBeGreaterThan(0)
    await waitFor(() => expect(container.querySelectorAll('[dir]')).toHaveLength(1))
  })
})
