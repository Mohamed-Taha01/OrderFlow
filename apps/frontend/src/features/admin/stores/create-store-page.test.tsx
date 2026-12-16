import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerFetch, renderPage } from '@/test/render'
import { CreateStorePage } from './create-store-page'

afterEach(() => vi.unstubAllGlobals())

describe('CreateStorePage', () => {
  it('shows the validation messages in Arabic, right to left', async () => {
    const fetch = answerFetch(500)
    const user = userEvent.setup()
    renderPage(<CreateStorePage />, { path: '/create-store' })

    expect(document.documentElement.dir).toBe('rtl')
    await user.type(screen.getByLabelText('رابط المتجر'), 'ab')
    await user.type(screen.getByLabelText('رمز المتجر'), 'r1')
    await user.click(screen.getByRole('button', { name: 'إنشاء المتجر' }))

    expect(await screen.findByText('هذا الحقل مطلوب')).toBeInTheDocument()
    expect(screen.getByText('الرابط يجب ألا يقل عن 3 أحرف')).toBeInTheDocument()
    expect(screen.getByText('رمز المتجر 4 حروف إنجليزية')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('uppercases the store code as it is typed', async () => {
    answerFetch(500)
    const user = userEvent.setup()
    renderPage(<CreateStorePage />, { path: '/create-store' })

    await user.type(screen.getByLabelText('رمز المتجر'), 'runx')
    expect(screen.getByLabelText('رمز المتجر')).toHaveValue('RUNX')
  })

  it('shows a taken slug under the slug field, in English left to right', async () => {
    const fetch = answerFetch(409, {
      code: 'slug_taken',
      message: 'The slug is taken',
      fields: { slug: 'taken' },
    })
    const user = userEvent.setup()
    renderPage(<CreateStorePage />, { path: '/create-store', locale: 'en' })

    expect(document.documentElement.dir).toBe('ltr')
    await user.type(screen.getByLabelText('Store name'), 'Run X')
    await user.type(screen.getByLabelText('Store address'), 'runx')
    await user.type(screen.getByLabelText('Store code'), 'runx')
    await user.click(screen.getByRole('button', { name: 'Create store' }))

    const slug = screen.getByLabelText('Store address')
    expect(await screen.findByText('Already taken')).toBeInTheDocument()
    expect(slug).toHaveAttribute('aria-invalid', 'true')
    expect(slug.getAttribute('aria-describedby')).toContain('slug-error')

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/admin/stores')
    expect(JSON.parse(init.body as string)).toEqual({ name: 'Run X', slug: 'runx', storeCode: 'RUNX' })
  })

  it('goes to the admin home once the store exists', async () => {
    answerFetch(201, {
      user: { id: 'u', email: 'a@b.co', emailVerified: true },
      disabled: false,
      membership: {
        storeId: 's',
        storeName: 'Run X',
        slug: 'runx',
        storeCode: 'RUNX',
        isOwner: true,
        permissions: [],
      },
    })
    const user = userEvent.setup()
    renderPage(<CreateStorePage />, { path: '/create-store' })

    await user.type(screen.getByLabelText('اسم المتجر'), 'Run X')
    await user.type(screen.getByLabelText('رابط المتجر'), 'runx')
    await user.type(screen.getByLabelText('رمز المتجر'), 'runx')
    await user.click(screen.getByRole('button', { name: 'إنشاء المتجر' }))

    expect(await screen.findByText('navigated')).toBeInTheDocument()
  })
})
