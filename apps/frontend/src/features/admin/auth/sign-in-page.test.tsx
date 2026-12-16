import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerFetch, renderPage } from '@/test/render'
import { SignInPage } from './sign-in-page'

afterEach(() => vi.unstubAllGlobals())

async function submit(email: string, password: string) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('البريد الإلكتروني'), email)
  await user.type(screen.getByLabelText('كلمة المرور'), password)
  await user.click(screen.getByRole('button', { name: 'دخول' }))
}

describe('SignInPage', () => {
  it('shows one message for a wrong email or password (FR-004)', async () => {
    answerFetch(401, { code: 'invalid_credentials', message: 'The email or password is wrong.' })
    renderPage(<SignInPage />, { path: '/sign-in' })

    await submit('owner@example.com', 'wrong-password')

    expect(
      await screen.findByText('البريد الإلكتروني أو كلمة المرور غير صحيحة'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('البريد الإلكتروني')).not.toHaveAttribute('aria-invalid')
  })

  it('shows the loading state while signing in', async () => {
    let answer: (response: Response) => void = () => {}
    vi.stubGlobal(
      'fetch',
      vi.fn().mockReturnValue(new Promise<Response>((resolve) => (answer = resolve))),
    )
    renderPage(<SignInPage />, { path: '/sign-in' })

    await submit('owner@example.com', 'a-long-password')

    const button = await screen.findByRole('button', { name: 'جار الدخول' })
    expect(button).toBeDisabled()
    answer(new Response(JSON.stringify({ code: 'invalid_credentials' }), { status: 401 }))
    expect(await screen.findByRole('button', { name: 'دخول' })).toBeEnabled()
  })

  it('says when there were too many attempts', async () => {
    answerFetch(429, { code: 'too_many_requests', message: 'Too many requests' })
    renderPage(<SignInPage />, { path: '/sign-in' })

    await submit('owner@example.com', 'a-long-password')

    expect(
      await screen.findByText('محاولات كثيرة، انتظر قليلًا ثم حاول مرة أخرى'),
    ).toBeInTheDocument()
  })

  it('goes to the admin once signed in', async () => {
    answerFetch(200, {
      user: { id: 'u', email: 'owner@example.com', emailVerified: true },
      disabled: false,
      membership: null,
    })
    renderPage(<SignInPage />, { path: '/sign-in' })

    await submit('owner@example.com', 'a-long-password')

    expect(await screen.findByText('navigated')).toBeInTheDocument()
  })
})
