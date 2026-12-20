import type { StoreSettings } from '@orderflow/shared'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderPage } from '@/test/render'
import { SettingsPage } from './settings-page'

afterEach(() => vi.unstubAllGlobals())

const current: StoreSettings = { shippingFee: '0.00', lowStockThreshold: 3, requireDifferentReviewer: false }

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

/** GET answers `settings`; PATCH answers `onPatch(body)`. Returns the mock. */
function serve(settings: StoreSettings, onPatch: (body: Record<string, unknown>) => [number, unknown] = (body) => [200, { ...settings, ...body }]) {
  const fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const [status, body] = onPatch(JSON.parse(String(init.body)))
      return json(status, body)
    }
    return json(200, settings)
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const patches = (fetch: ReturnType<typeof serve>) =>
  fetch.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')
    .map(([url, init]) => [String(url), JSON.parse(String((init as RequestInit).body))])

describe('SettingsPage', () => {
  describe('shipping fee (US2)', () => {
    it('shows the current fee and sends only the changed fee', async () => {
      const fetch = serve(current)
      const user = userEvent.setup()
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })

      const fee = await screen.findByLabelText('Flat shipping fee (EGP)')
      expect(fee).toHaveValue('0.00')
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()

      await user.clear(fee)
      await user.type(fee, '60')
      await user.click(screen.getByRole('button', { name: 'Save' }))

      await waitFor(() => expect(patches(fetch)).toEqual([['/api/admin/settings', { shippingFee: '60.00' }]]))
      expect(await screen.findByText('Settings saved')).toBeInTheDocument()
      expect(fee).toHaveValue('60.00')
    })

    it('shows a negative fee as a field error without a request', async () => {
      const fetch = serve(current)
      const user = userEvent.setup()
      renderPage(<SettingsPage />, { path: '/settings' })

      const fee = await screen.findByLabelText('رسوم الشحن الثابتة (ج.م)')
      await user.clear(fee)
      await user.type(fee, '-5')
      await user.click(screen.getByRole('button', { name: 'حفظ' }))

      expect(await screen.findByText('الرسوم لا تكون سالبة')).toBeInTheDocument()
      expect(patches(fetch)).toEqual([])
    })

    it("puts the server's refusal under its field", async () => {
      serve(current, () => [400, { code: 'invalid_input', message: 'x', fields: { shippingFee: 'money_invalid' } }])
      const user = userEvent.setup()
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })

      const fee = await screen.findByLabelText('Flat shipping fee (EGP)')
      await user.clear(fee)
      await user.type(fee, '70')
      await user.click(screen.getByRole('button', { name: 'Save' }))
      expect(await screen.findByText('Type the amount in digits, like 50 or 49.50')).toBeInTheDocument()
    })
  })

  describe('low-stock threshold (US3)', () => {
    it('sends the threshold as a number', async () => {
      const fetch = serve(current)
      const user = userEvent.setup()
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })

      const threshold = await screen.findByLabelText('Low-stock threshold')
      expect(threshold).toHaveValue(3)
      await user.clear(threshold)
      await user.type(threshold, '5')
      await user.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(patches(fetch)).toEqual([['/api/admin/settings', { lowStockThreshold: 5 }]]))
    })

    it('refuses 1001 on the field', async () => {
      const fetch = serve(current)
      const user = userEvent.setup()
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })

      const threshold = await screen.findByLabelText('Low-stock threshold')
      await user.clear(threshold)
      await user.type(threshold, '1001')
      await user.click(screen.getByRole('button', { name: 'Save' }))
      expect(await screen.findByText('Type a whole number from 0 to 1000')).toBeInTheDocument()
      expect(patches(fetch)).toEqual([])
    })
  })

  describe('different reviewer (US4)', () => {
    it('shows the current value and sends the switch when changed', async () => {
      const fetch = serve(current)
      const user = userEvent.setup()
      renderPage(<SettingsPage />, { path: '/settings' })

      const box = await screen.findByRole('checkbox', { name: 'المراجع يجب أن يكون شخصًا غير من جهّز الطلب' })
      expect(box).not.toBeChecked()
      await user.click(box)
      expect(box).toBeChecked()
      await user.click(screen.getByRole('button', { name: 'حفظ' }))
      await waitFor(() =>
        expect(patches(fetch)).toEqual([['/api/admin/settings', { requireDifferentReviewer: true }]]),
      )
    })
  })

  describe('states (FR-019)', () => {
    it('shows not allowed for a member without settings.manage', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(() => json(403, { code: 'permission_denied', message: 'x', fields: { permission: 'settings.manage' } })),
      )
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })
      expect(
        await screen.findByText('Changing settings needs the manage-settings permission. Ask the store owner.'),
      ).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    })

    it('shows the loading state, then an error with a retry', async () => {
      vi.stubGlobal('fetch', vi.fn().mockImplementation(() => json(500, { code: 'internal', message: 'x' })))
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })
      expect(screen.getByRole('status')).toHaveTextContent('Loading')
      expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })
  })
})
