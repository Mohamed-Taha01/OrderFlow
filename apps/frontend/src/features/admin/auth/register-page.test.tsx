import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerFetch, renderPage } from '@/test/render'
import { RegisterPage } from './register-page'

afterEach(() => vi.unstubAllGlobals())

describe('RegisterPage', () => {
  it('shows the validation messages in Arabic, right to left', async () => {
    const fetch = answerFetch(500)
    const user = userEvent.setup()
    renderPage(<RegisterPage />, { path: '/register' })

    expect(document.documentElement.dir).toBe('rtl')
    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'not-an-email')
    await user.type(screen.getByLabelText('كلمة المرور'), 'short')
    await user.click(screen.getByRole('button', { name: /إنشاء/ }))

    expect(await screen.findByText('البريد الإلكتروني غير صحيح')).toBeInTheDocument()
    expect(screen.getByText('كلمة المرور يجب ألا تقل عن 10 أحرف')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows a registered email under the email field, in English left to right', async () => {
    answerFetch(409, {
      code: 'email_taken',
      message: 'The email is taken',
      fields: { email: 'taken' },
    })
    const user = userEvent.setup()
    renderPage(<RegisterPage />, { path: '/register', locale: 'en' })

    expect(document.documentElement.dir).toBe('ltr')
    await user.type(screen.getByLabelText('Email'), 'owner@example.com')
    await user.type(screen.getByLabelText('Password'), 'a-long-password')
    await user.click(screen.getByRole('button', { name: /create/i }))

    expect(await screen.findByText('Already taken')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
  })

  it('goes to the check-your-mail step after registering', async () => {
    answerFetch(201, {
      user: { id: 'u', email: 'owner@example.com', emailVerified: false },
      disabled: false,
      membership: null,
    })
    const user = userEvent.setup()
    renderPage(<RegisterPage />, { path: '/register' })

    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'owner@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'a-long-password')
    await user.click(screen.getByRole('button', { name: /إنشاء/ }))

    expect(await screen.findByText('navigated')).toBeInTheDocument()
  })
})
