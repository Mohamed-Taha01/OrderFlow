import type { TrackingView } from '@orderflow/shared'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerFetch, renderPage } from '@/test/render'
import { TrackingPage } from './tracking-page'

afterEach(() => vi.unstubAllGlobals())

const line = (productName: string, quantity = 1) => ({ productName, size: 'M', color: 'أسود', quantity, unitPrice: '350.00' })

const tracked = (extra: Partial<TrackingView> = {}): TrackingView => ({
  orderNumber: 'RUNX-2612-0042',
  createdAt: '2026-12-18T10:00:00.000Z',
  label: 'partially_shipped',
  governorate: 'Cairo',
  maskedPhone: '+20 10•• ••• 678',
  total: '1100.00',
  deposit: null,
  balanceDue: '1100.00',
  preparing: [line('بنطلون جينز', 2)],
  shipments: [{ courier: 'بوسطة', trackingNumber: 'BST-99812', lines: [line('قميص كتان')] }],
  ...extra,
})

function open(path = '/track', locale: 'ar' | 'en' = 'ar') {
  return renderPage(<TrackingPage slug="runx" home="/" />, { path, route: '/track', locale })
}

async function lookUp(number = 'runx-2612-0042', phone = '01012345678') {
  const form = screen.getByRole('form')
  const field = within(form).getByLabelText(/رقم الطلب|Order number/)
  await userEvent.clear(field)
  await userEvent.type(field, number)
  await userEvent.type(within(form).getByLabelText(/رقم الموبايل|Mobile number/), phone)
  await userEvent.click(within(form).getByRole('button'))
}

describe('TrackingPage', () => {
  it('asks for both fields before sending anything', async () => {
    const fetch = answerFetch(200, tracked())
    open()
    await userEvent.click(screen.getByRole('button', { name: 'تتبع الطلب' }))
    expect(await screen.findAllByText('هذا الحقل مطلوب')).toHaveLength(2)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('sends a POST with the number normalised, and shows both lists during a partial shipment', async () => {
    const fetch = answerFetch(200, tracked())
    open()
    await lookUp('runx 2612 0042')
    expect(await screen.findByTestId('label')).toHaveTextContent('تم شحن جزء من الطلب')
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/public/stores/runx/tracking')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ orderNumber: 'RUNX26120042', phone: '01012345678' })

    expect(screen.getByRole('list', { name: 'قيد التجهيز' })).toHaveTextContent('بنطلون جينز')
    const shipment = screen.getByRole('article', { name: 'الشحنة ١' })
    expect(shipment).toHaveTextContent('بوسطة')
    expect(within(shipment).getByText('BST-99812')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('+20 10•• ••• 678')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('القاهرة')).toBeInTheDocument()
    expect(screen.queryByText(/معلّق|Held/)).not.toBeInTheDocument()
  })

  it.each([
    ['pending_confirmation', 'قيد التأكيد'],
    ['awaiting_deposit', 'بانتظار العربون'],
    ['confirmed', 'مؤكد'],
    ['preparing', 'جاري التجهيز'],
    ['shipped', 'تم الشحن'],
    ['delivered', 'تم التسليم'],
    ['cancelled', 'ملغي'],
  ] as const)('shows the %s label in Arabic', async (label, text) => {
    answerFetch(200, tracked({ label, preparing: [], shipments: [] }))
    open()
    await lookUp()
    expect(await screen.findByTestId('label')).toHaveTextContent(text)
  })

  it('says "not found" and "too many" in Arabic', async () => {
    answerFetch(404, { code: 'order_not_found', message: 'Order not found.' })
    open()
    await lookUp()
    expect(await screen.findByRole('alert')).toHaveTextContent('لم نجد طلبًا بهذا الرقم وهذا الموبايل')

    vi.unstubAllGlobals()
    answerFetch(429, { code: 'too_many_requests', message: 'Too many requests.' })
    await userEvent.click(screen.getByRole('button', { name: 'تتبع الطلب' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('حاولت كثيراً، حاول مرة أخرى بعد قليل')
  })

  it('pre-fills the number from ?number=, and reads in English', async () => {
    answerFetch(200, tracked({ label: 'delivered' }))
    open('/track?number=RUNX-2612-0042', 'en')
    expect(screen.getByLabelText('Order number')).toHaveValue('RUNX-2612-0042')
    expect(screen.getByRole('heading', { name: 'Track your order' })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Mobile number'), '01012345678')
    await userEvent.click(screen.getByRole('button', { name: 'Track order' }))
    expect(await screen.findByTestId('label')).toHaveTextContent('Delivered')
  })
})
