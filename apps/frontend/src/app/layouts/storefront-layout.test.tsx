import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PageNotFound } from '@/features/storefront/catalog/components/status-views'
import { renderPage } from '@/test/render'
import { useUiStore } from '@/stores/ui-store'
import { StorefrontLayout } from './storefront-layout'

afterEach(() => vi.unstubAllGlobals())

function store(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })),
    ),
  )
}

const runx = { name: 'رن إكس', slug: 'runx', logoUrl: null, primaryColor: '#fde68a', defaultLanguage: 'ar' }

describe('StorefrontLayout', () => {
  it("shows the store's name, its first letter for a missing logo, and its color with readable text", async () => {
    store(200, runx)
    const { container } = renderPage(
      <StorefrontLayout slug="runx" home="/">
        <p>page</p>
      </StorefrontLayout>,
    )
    expect(await screen.findByText('رن إكس')).toBeInTheDocument()
    expect(screen.getByText('ر')).toBeInTheDocument()
    const root = container.querySelector('[style]') as HTMLElement
    expect(root.style.getPropertyValue('--primary')).toBe('#fde68a')
    expect(root.style.getPropertyValue('--primary-foreground')).toBe('#000000')
    expect(document.title).toBe('رن إكس')
  })

  it('shows the same "store not found" page for an unknown or disabled store', async () => {
    store(404, { code: 'store_not_found' })
    renderPage(
      <StorefrontLayout slug="nope" home="/">
        <p>page</p>
      </StorefrontLayout>,
    )
    expect(await screen.findByText('المتجر غير موجود')).toBeInTheDocument()
    expect(screen.queryByText('page')).not.toBeInTheDocument()
  })

  it("opens in the store's language, and keeps the customer's switch for that store only", async () => {
    store(200, { ...runx, primaryColor: null, defaultLanguage: 'en' })
    renderPage(
      <StorefrontLayout slug="runx" home="/">
        <p>page</p>
      </StorefrontLayout>,
    )
    await waitFor(() => expect(document.documentElement).toHaveAttribute('dir', 'ltr'))
    await userEvent.click(screen.getByRole('button', { name: 'العربية' }))
    await waitFor(() => expect(document.documentElement).toHaveAttribute('dir', 'rtl'))
    expect(useUiStore.getState().storefrontLocale).toEqual({ runx: 'ar' })
    // The admin's own language is untouched.
    expect(useUiStore.getState().adminLocale).toBe('ar')
  })

  it('shows "page not found" for a path the storefront does not have', () => {
    renderPage(<PageNotFound home="/s/runx" />)
    expect(screen.getByText('الصفحة غير موجودة')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'العودة إلى المتجر' })).toHaveAttribute('href', '/s/runx')
  })
})
