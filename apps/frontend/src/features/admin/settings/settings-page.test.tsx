import type { StoreSettings } from '@orderflow/shared'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderPage } from '@/test/render'
import { SettingsPage } from './settings-page'

afterEach(() => vi.unstubAllGlobals())

const current: StoreSettings = {
  name: 'Nour Shoes',
  logoUrl: null,
  primaryColor: null,
  defaultLanguage: 'ar',
  description: null,
  contactPhone: '+201012345678',
  contactEmail: null,
  contactAddress: null,
  slug: 'nour',
  storeCode: 'NOUR',
  currency: 'EGP',
  timezone: 'Africa/Cairo',
  shippingFee: '0.00',
  lowStockThreshold: 3,
  requireDifferentReviewer: false,
}

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

/** GET answers `settings`; PATCH answers `onPatch(body)`; PUT and DELETE are the logo routes. Returns the mock. */
function serve(
  settings: StoreSettings,
  onPatch: (body: Record<string, unknown>) => [number, unknown] = (body) => [200, { ...settings, ...body }],
  onLogo: () => [number, unknown] = () => [200, { logoUrl: 'http://files.test/stores/s/logo/new.png' }],
) {
  const fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const [status, body] = onPatch(JSON.parse(String(init.body)))
      return json(status, body)
    }
    if (init?.method === 'PUT') {
      const [status, body] = onLogo()
      return json(status, body)
    }
    if (init?.method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }))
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
  describe('store identity (specs/012-release-candidate US1)', () => {
    it('shows the identity, with what is fixed at creation as read-only text', async () => {
      serve(current)
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })

      expect(await screen.findByLabelText('Store name')).toHaveValue('Nour Shoes')
      expect(screen.getByLabelText(/Mobile number/)).toHaveValue('+201012345678')
      expect(screen.getByLabelText('Default storefront language')).toHaveValue('ar')
      expect(screen.getByText('nour')).toBeInTheDocument()
      expect(screen.getByText('NOUR')).toBeInTheDocument()
      expect(screen.getByText('EGP')).toBeInTheDocument()
      expect(screen.getByText('Africa/Cairo')).toBeInTheDocument()
      expect(screen.queryByRole('textbox', { name: 'Store address' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Save identity' })).toBeDisabled()
    })

    it('sends only the changed identity fields, in their stored form', async () => {
      const fetch = serve(current)
      const user = userEvent.setup()
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })

      const name = await screen.findByLabelText('Store name')
      await user.clear(name)
      await user.type(name, 'Nour Shoes Cairo')
      await user.type(screen.getByLabelText('Store color'), '#0F766E')
      await user.selectOptions(screen.getByLabelText('Default storefront language'), 'en')
      await user.type(screen.getByLabelText('About the store'), 'Handmade shoes')
      const phone = screen.getByLabelText(/Mobile number/)
      await user.clear(phone)
      await user.type(phone, '01112345678')
      await user.click(screen.getByRole('button', { name: 'Save identity' }))

      await waitFor(() =>
        expect(patches(fetch)).toEqual([
          [
            '/api/admin/settings',
            {
              name: 'Nour Shoes Cairo',
              primaryColor: '#0f766e',
              defaultLanguage: 'en',
              description: 'Handmade shoes',
              contactPhone: '+201112345678',
            },
          ],
        ]),
      )
      expect(await screen.findByText('Settings saved')).toBeInTheDocument()
    })

    it('requires the phone in the form, without a request (spec FR-002)', async () => {
      const fetch = serve({ ...current, contactPhone: null })
      const user = userEvent.setup()
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })

      const name = await screen.findByLabelText('Store name')
      await user.type(name, ' 2')
      await user.click(screen.getByRole('button', { name: 'Save identity' }))
      expect(await screen.findByText('This field is required')).toBeInTheDocument()
      expect(patches(fetch)).toEqual([])
    })

    it("puts the server's refusal under its field", async () => {
      serve(current, () => [400, { code: 'invalid_input', message: 'x', fields: { contactEmail: 'email_invalid' } }])
      const user = userEvent.setup()
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })

      await user.type(await screen.findByLabelText('Email (optional)'), 'a@b.eg')
      await user.click(screen.getByRole('button', { name: 'Save identity' }))
      expect(await screen.findByText('Type a valid email address')).toBeInTheDocument()
    })

    it('uploads a chosen logo and shows it', async () => {
      const fetch = serve(current)
      const user = userEvent.setup()
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })

      await screen.findByRole('button', { name: 'Upload a logo' })
      const file = new File(['png'], 'logo.png', { type: 'image/png' })
      await user.upload(screen.getByLabelText('Store logo', { selector: 'input' }), file)

      expect(await screen.findByRole('img', { name: 'Store logo' })).toHaveAttribute(
        'src',
        'http://files.test/stores/s/logo/new.png',
      )
      const put = fetch.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
      expect(put?.[0]).toBe('/api/admin/settings/logo')
      expect(((put?.[1] as RequestInit).body as FormData).get('file')).toBeInstanceOf(File)
      expect(screen.getByRole('button', { name: 'Change the logo' })).toBeInTheDocument()
    })

    it('refuses a file of another type before sending it', async () => {
      const fetch = serve(current)
      const user = userEvent.setup({ applyAccept: false })
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })

      await screen.findByRole('button', { name: 'Upload a logo' })
      await user.upload(
        screen.getByLabelText('Store logo', { selector: 'input' }),
        new File(['%PDF'], 'logo.pdf', { type: 'application/pdf' }),
      )
      expect(await screen.findByRole('alert')).toHaveTextContent('The logo must be JPEG, PNG, or WebP')
      expect(fetch.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')).toBe(false)
    })

    it('removes the logo after confirmation', async () => {
      const fetch = serve({ ...current, logoUrl: 'http://files.test/stores/s/logo/old.png' })
      const confirm = vi.fn().mockReturnValue(true)
      vi.stubGlobal('confirm', confirm)
      const user = userEvent.setup()
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })

      await user.click(await screen.findByRole('button', { name: 'Remove the logo' }))
      expect(confirm).toHaveBeenCalled()
      await waitFor(() =>
        expect(fetch.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')).toBe(true),
      )
      expect(await screen.findByRole('button', { name: 'Upload a logo' })).toBeInTheDocument()
      expect(screen.queryByRole('img', { name: 'Store logo' })).not.toBeInTheDocument()
    })

    it('renders the identity card in Arabic', async () => {
      serve(current)
      renderPage(<SettingsPage />, { path: '/settings' })
      expect(await screen.findByRole('heading', { name: 'هوية المتجر' })).toBeInTheDocument()
      expect(screen.getByLabelText('اسم المتجر')).toHaveValue('Nour Shoes')
      expect(screen.getByRole('button', { name: 'حفظ الهوية' })).toBeInTheDocument()
    })
  })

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
      expect(screen.queryByRole('form', { name: 'Store identity' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Upload a logo' })).not.toBeInTheDocument()
    })

    it('shows the loading state, then an error with a retry', async () => {
      vi.stubGlobal('fetch', vi.fn().mockImplementation(() => json(500, { code: 'internal', message: 'x' })))
      renderPage(<SettingsPage />, { path: '/settings', locale: 'en' })
      expect(screen.getByRole('status')).toHaveTextContent('Loading')
      expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })
  })
})
