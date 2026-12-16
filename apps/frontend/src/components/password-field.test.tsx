import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { AppProviders } from '@/app/providers'
import { useUiStore } from '@/stores/ui-store'
import { PasswordField } from './password-field'

function renderField() {
  return render(
    <AppProviders>
      <PasswordField id="password" label="كلمة المرور" hint="10 أحرف على الأقل" error="مطلوب" />
    </AppProviders>,
  )
}

describe('PasswordField', () => {
  beforeEach(() => useUiStore.setState({ locale: 'ar' }))

  it('hides the password until the eye is pressed, then hides it again', async () => {
    const user = userEvent.setup()
    renderField()
    const input = screen.getByLabelText('كلمة المرور')
    await user.type(input, 'secret-password')
    expect(input).toHaveAttribute('type', 'password')

    await user.click(screen.getByRole('button', { name: 'إظهار كلمة المرور' }))
    expect(input).toHaveAttribute('type', 'text')
    expect(input).toHaveValue('secret-password')
    expect(screen.getByRole('button', { name: 'إخفاء كلمة المرور' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'إخفاء كلمة المرور' }))
    expect(input).toHaveAttribute('type', 'password')
  })

  it('names the button in English too, and keeps the hint and error wired', async () => {
    useUiStore.setState({ locale: 'en' })
    renderField()
    expect(screen.getByRole('button', { name: 'Show password' })).toBeInTheDocument()
    const input = screen.getByLabelText('كلمة المرور')
    expect(input).toHaveAttribute('aria-describedby', 'password-error password-hint')
    expect(input).toHaveAttribute('aria-invalid', 'true')
  })

  it('does not submit the form it sits in', async () => {
    const user = userEvent.setup()
    let submitted = false
    render(
      <AppProviders>
        <form onSubmit={(event) => (event.preventDefault(), (submitted = true))}>
          <PasswordField id="password" label="كلمة المرور" />
        </form>
      </AppProviders>,
    )
    await user.click(screen.getByRole('button', { name: 'إظهار كلمة المرور' }))
    expect(submitted).toBe(false)
  })
})
