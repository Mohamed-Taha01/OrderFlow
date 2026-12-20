import type { DashboardView, Me } from '@orderflow/shared'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerFetch, renderPage } from '@/test/render'
import { DASHBOARD_REFRESH_MS } from './api'
import { DashboardPage } from './dashboard-page'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const membership: NonNullable<Me['membership']> = {
  storeId: '00000000-0000-4000-8000-000000000001',
  storeName: 'رن إكس',
  slug: 'runx',
  storeCode: 'RUNX',
  isOwner: true,
  permissions: [],
}

const view: DashboardView = {
  queues: {
    awaiting_confirmation: 12,
    awaiting_deposit: 3,
    ready: 8,
    in_fulfillment: 4,
    on_hold: 0,
    out_for_delivery: 15,
  },
  lowStock: 6,
  lowStockThreshold: 3,
}

const dashboardCalls = (fetch: ReturnType<typeof answerFetch>) =>
  fetch.mock.calls.filter(([url]) => String(url).endsWith('/api/admin/dashboard')).length

describe('DashboardPage', () => {
  it('shows the seven counters in Arabic, each linking to its list', async () => {
    answerFetch(200, view)
    renderPage(<DashboardPage membership={membership} />)

    const counter = async (label: string) => screen.findByRole('link', { name: new RegExp(label) })
    expect(await counter('بانتظار التأكيد')).toHaveAttribute('href', '/orders?queue=awaiting_confirmation')
    expect(await counter('بانتظار العربون')).toHaveAttribute('href', '/orders?queue=awaiting_deposit')
    expect(await counter('جاهز للتجهيز')).toHaveAttribute('href', '/orders?queue=ready')
    expect(await counter('جاري التجهيز')).toHaveAttribute('href', '/orders?queue=in_fulfillment')
    expect(await counter('معلّق')).toHaveAttribute('href', '/orders?queue=on_hold')
    expect(await counter('خرج للتوصيل')).toHaveAttribute('href', '/orders?queue=out_for_delivery')
    expect(await counter('أصناف مخزونها منخفض')).toHaveAttribute('href', '/stock/low')

    expect((await counter('بانتظار التأكيد')).textContent).toContain('١٢')
    // A counter at zero still shows, with 0.
    expect((await counter('معلّق')).textContent).toContain('٠')
    expect(screen.getByText(/المتاح ٣ أو أقل/)).toBeInTheDocument()
    // The store's name stays the page heading, as on the admin home before week 11 (scenario 14).
    expect(screen.getByRole('heading', { level: 1, name: 'رن إكس' })).toBeInTheDocument()
  })

  it('shows the counters in English with the store address under them', async () => {
    answerFetch(200, view)
    renderPage(<DashboardPage membership={membership} />, { locale: 'en' })

    expect(await screen.findByRole('link', { name: /Out for delivery/ })).toHaveTextContent('15')
    expect(screen.getByRole('link', { name: /Low-stock variants/ })).toHaveTextContent('6')
    expect(screen.getByText('Store address')).toBeInTheDocument()
    expect(screen.getByText('RUNX')).toBeInTheDocument()
  })

  it('shows the loading state, then an error with a retry that loads again', async () => {
    const fetch = answerFetch(500, { code: 'internal' })
    renderPage(<DashboardPage membership={membership} />, { locale: 'en' })

    expect(screen.getByRole('status')).toHaveTextContent('Loading')
    const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 3000 })
    fetch.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(view), { status: 200, headers: { 'Content-Type': 'application/json' } })),
    )
    await userEvent.click(retry)
    expect(await screen.findByRole('link', { name: /Out for delivery/ })).toHaveTextContent('15')
  })

  it('fetches the counters again after a minute and when the window regains focus (FR-006)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const fetch = answerFetch(200, view)
    renderPage(<DashboardPage membership={membership} />, { locale: 'en' })
    await screen.findByRole('link', { name: /Out for delivery/ })
    expect(dashboardCalls(fetch)).toBe(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(DASHBOARD_REFRESH_MS)
    })
    await waitFor(() => expect(dashboardCalls(fetch)).toBe(2))

    act(() => {
      fireEvent.focus(window)
      window.dispatchEvent(new Event('visibilitychange'))
    })
    await waitFor(() => expect(dashboardCalls(fetch)).toBeGreaterThanOrEqual(3))
  })
})
