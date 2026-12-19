import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { AppProviders } from '@/app/providers'
import { useUiStore } from '@/stores/ui-store'
import { saveLastOrder } from './last-order'
import { OrderPlacedPage } from './order-placed-page'
import { confirmation, SLUG } from './test-support'

/** Renders the page over whatever this device already holds (renderPage would clear it). */
function open(locale: 'ar' | 'en' = 'ar') {
  useUiStore.setState({ locale, adminLocale: locale, storefrontLocale: {} })
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={['/order-placed']}>
        <OrderPlacedPage slug={SLUG} home="/" />
      </MemoryRouter>
    </AppProviders>,
  )
}

describe('OrderPlacedPage', () => {
  it('shows the number, lines, totals, and that the store will call', () => {
    localStorage.clear()
    saveLastOrder(SLUG, confirmation())
    open()
    expect(screen.getByRole('heading', { name: 'تم استلام طلبك' })).toBeInTheDocument()
    const number = screen.getByTestId('order-number')
    expect(number).toHaveTextContent('RUNX-2612-0001')
    expect(number).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('قميص كتان')).toBeInTheDocument()
    expect(screen.getByTestId('total')).toHaveTextContent('٥٥٠')
    expect(screen.getByText('سيتواصل معك المتجر لتأكيد الطلب قبل الشحن. احتفظ برقم الطلب.')).toBeInTheDocument()
    expect(document.title).toContain('RUNX-2612-0001')
    // specs/010-shipping-tracking: tracking opens with the number filled in.
    expect(screen.getByRole('link', { name: 'تتبع طلبك' })).toHaveAttribute('href', '/track?number=RUNX-2612-0001')
  })

  it('shows "free shipping" for a zero fee', () => {
    localStorage.clear()
    saveLastOrder(SLUG, confirmation({ shippingFee: '0.00', total: '500.00' }))
    open()
    expect(screen.getByText('شحن مجاني')).toBeInTheDocument()
  })

  it('without a record on this device, offers the way back to the store', () => {
    localStorage.clear()
    saveLastOrder('another-store', confirmation())
    open()
    expect(screen.getByText('لا يوجد طلب حديث على هذا الجهاز')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'العودة إلى المتجر' })).toHaveAttribute('href', '/')
    expect(screen.queryByTestId('order-number')).not.toBeInTheDocument()
  })

  it('reads in English, keeping the order number left to right and no other direction', () => {
    localStorage.clear()
    saveLastOrder(SLUG, confirmation())
    const { container } = open('en')
    expect(screen.getByRole('heading', { name: 'We received your order' })).toBeInTheDocument()
    expect(screen.getByTestId('total')).toHaveTextContent('550.00')
    expect(screen.getByTestId('order-number')).toHaveAttribute('dir', 'ltr')
    expect(container.querySelectorAll('[dir]')).toHaveLength(1)
  })
})
