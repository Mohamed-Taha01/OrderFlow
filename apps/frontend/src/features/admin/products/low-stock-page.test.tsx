import type { LowStockRow, Page } from '@orderflow/shared'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerFetch, renderPage } from '@/test/render'
import { LowStockPage } from './low-stock-page'

afterEach(() => vi.unstubAllGlobals())

const row = (extra: Partial<LowStockRow> = {}): LowStockRow => ({
  variantId: '00000000-0000-4000-8000-000000000011',
  productId: '00000000-0000-4000-8000-000000000001',
  productName: 'تيشيرت قطن',
  sku: 'TS-BLK-M',
  size: 'M',
  color: 'أسود',
  physical: 5,
  reserved: 3,
  available: 2,
  ...extra,
})

const page = (items: LowStockRow[], extra: Partial<Page<LowStockRow>> = {}): Page<LowStockRow> => ({
  items,
  page: 1,
  pageSize: 25,
  total: items.length,
  ...extra,
})

describe('LowStockPage', () => {
  it('lists each low variant with its product link, SKU, size, color, and the three quantities', async () => {
    const fetch = answerFetch(200, page([row(), row({ variantId: 'v2', size: null, color: null, sku: 'CAP-1', physical: 0, reserved: 0, available: 0 })]))
    renderPage(<LowStockPage />, { path: '/stock/low' })

    const links = await screen.findAllByRole('link', { name: 'تيشيرت قطن' })
    expect(links[0]).toHaveAttribute('href', '/products/00000000-0000-4000-8000-000000000001')
    expect(screen.getAllByText('TS-BLK-M').length).toBeGreaterThan(0)
    expect(screen.getAllByText('M / أسود').length).toBeGreaterThan(0)
    expect(screen.getAllByText('٢').length).toBeGreaterThan(0)
    expect(screen.getByText('مخزون منخفض')).toBeInTheDocument()
    expect(fetch.mock.calls.map(([url]) => String(url))).toContain('/api/admin/stock/low')
  })

  it('pages through the list', async () => {
    const fetch = answerFetch(200, page([row()], { total: 30 }))
    const user = userEvent.setup()
    renderPage(<LowStockPage />, { path: '/stock/low', locale: 'en' })
    await screen.findAllByText('TS-BLK-M')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() =>
      expect(fetch.mock.calls.map(([url]) => String(url))).toContain('/api/admin/stock/low?page=2'),
    )
  })

  it('says so when nothing is low', async () => {
    answerFetch(200, page([]))
    renderPage(<LowStockPage />, { path: '/stock/low', locale: 'en' })
    expect(await screen.findByText('No variant is at or below the low-stock threshold.')).toBeInTheDocument()
  })

  it('shows an error with a retry', async () => {
    answerFetch(500, { code: 'internal' })
    renderPage(<LowStockPage />, { path: '/stock/low', locale: 'en' })
    expect(await screen.findByRole('button', { name: 'Try again' }, { timeout: 3000 })).toBeInTheDocument()
  })
})
