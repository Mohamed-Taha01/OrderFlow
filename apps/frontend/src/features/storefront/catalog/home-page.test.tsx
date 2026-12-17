import type { Page, StorefrontProductCard } from '@orderflow/shared'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderPage } from '@/test/render'
import { HomePage } from './home-page'
import { answerByPath } from './test-api'

afterEach(() => vi.unstubAllGlobals())

const SHIRTS = '6f1c1d2e-8b0a-4c39-9a51-3f3b8f1d2c4e'

const card = (id: string, extra: Partial<StorefrontProductCard> = {}): StorefrontProductCard => ({
  id,
  name: `Product ${id}`,
  imageUrl: null,
  price: '250.00',
  priceFrom: false,
  soldOut: false,
  ...extra,
})

const page = (items: StorefrontProductCard[], extra: Partial<Page<StorefrontProductCard>> = {}) => ({
  body: { items, page: 1, pageSize: 24, total: items.length, ...extra },
})

const categories = { body: [{ id: SHIRTS, name: 'قمصان' }] }

describe('HomePage', () => {
  it('shows each card with its price, a starting price only when prices differ, and the sold-out mark', async () => {
    answerByPath({
      '/public/stores/runx/products': page([
        card('a', { name: 'قميص كتان', priceFrom: true }),
        card('b', { name: 'بنطلون', soldOut: true }),
      ]),
      '/public/stores/runx/categories': categories,
    })
    renderPage(<HomePage slug="runx" />)

    const shirt = (await screen.findByText('قميص كتان')).closest('a')!
    expect(within(shirt).getByText('يبدأ من')).toBeInTheDocument()
    expect(within(shirt).queryByText('نفدت الكمية')).not.toBeInTheDocument()
    expect(shirt).toHaveAttribute('href', '/p/a')

    const pants = screen.getByText('بنطلون').closest('a')!
    expect(within(pants).getByText('نفدت الكمية')).toBeInTheDocument()
    expect(within(pants).queryByText('يبدأ من')).not.toBeInTheDocument()
    // No stock label on a card with stock (clarification).
    expect(screen.queryByText('متوفر')).not.toBeInTheDocument()
  })

  it('shows a store with nothing for sale as coming soon, not an error', async () => {
    answerByPath({ '/public/stores/runx/products': page([]), '/public/stores/runx/categories': { body: [] } })
    renderPage(<HomePage slug="runx" />)
    expect(await screen.findByText('المنتجات تظهر هنا قريبًا.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('moves to the next page through the address', async () => {
    const fetch = answerByPath({
      '/public/stores/runx/products': page([card('a')], { total: 30 }),
      '/public/stores/runx/products?page=2': page([card('z', { name: 'Last one' })], { page: 2, total: 30 }),
      '/public/stores/runx/categories': categories,
    })
    renderPage(<HomePage slug="runx" />)
    await userEvent.click(await screen.findByRole('button', { name: /التالي/ }))
    expect(await screen.findByText('Last one')).toBeInTheDocument()
    expect(screen.getByText('صفحة ٢ من ٢')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/public/stores/runx/products?page=2', expect.anything())
  })

  it('filters by a category, then searches inside it, each from page 1', async () => {
    const fetch = answerByPath({
      '/public/stores/runx/products': page([card('a')]),
      [`/public/stores/runx/products?category=${SHIRTS}`]: page([card('s', { name: 'Shirt only' })]),
      [`/public/stores/runx/products?category=${SHIRTS}&q=%D8%A7%D8%A8%D9%8A%D8%B6`]: page([card('w', { name: 'قميص أبيض' })]),
      '/public/stores/runx/categories': categories,
    })
    renderPage(<HomePage slug="runx" />)

    await userEvent.click(await screen.findByRole('button', { name: 'قمصان' }))
    expect(await screen.findByText('Shirt only')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'قمصان' })).toHaveAttribute('aria-pressed', 'true')

    await userEvent.type(screen.getByRole('searchbox', { name: 'ابحث في المنتجات' }), 'ابيض{Enter}')
    expect(await screen.findByText('قميص أبيض')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith(
      `/api/public/stores/runx/products?category=${SHIRTS}&q=%D8%A7%D8%A8%D9%8A%D8%B6`,
      expect.anything(),
    )
  })

  it('says when nothing matches, and clears back to every product', async () => {
    answerByPath({
      '/public/stores/runx/products?q=zzz': page([]),
      '/public/stores/runx/products': page([card('a', { name: 'Back again' })]),
      '/public/stores/runx/categories': categories,
    })
    renderPage(<HomePage slug="runx" />, { path: '/?q=zzz', route: '/' })
    expect(await screen.findByText('لا توجد منتجات مطابقة')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'عرض كل المنتجات' }))
    expect(await screen.findByText('Back again')).toBeInTheDocument()
  })

  it('offers page 1 when the address names a page past the end', async () => {
    answerByPath({
      '/public/stores/runx/products?page=9': page([], { page: 9, total: 3 }),
      '/public/stores/runx/products': page([card('a', { name: 'First page' })]),
      '/public/stores/runx/categories': categories,
    })
    renderPage(<HomePage slug="runx" />, { path: '/?page=9', route: '/' })
    await userEvent.click(await screen.findByRole('button', { name: 'العودة إلى الصفحة الأولى' }))
    expect(await screen.findByText('First page')).toBeInTheDocument()
  })

  it('reads in English, left to right, with the product text as typed', async () => {
    answerByPath({
      '/public/stores/runx/products': page([card('a', { name: 'قميص كتان', priceFrom: true, soldOut: true })]),
      '/public/stores/runx/categories': categories,
    })
    renderPage(<HomePage slug="runx" />, { locale: 'en' })
    expect(await screen.findByText('قميص كتان')).toBeInTheDocument()
    expect(screen.getByText('From')).toBeInTheDocument()
    expect(screen.getByText('Sold out')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'All products' })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
  })
})
