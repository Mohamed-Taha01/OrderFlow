import { zodResolver } from '@hookform/resolvers/zod'
import { egyptianPhoneSchema } from '@orderflow/shared'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useForm } from 'react-hook-form'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

const schema = z.object({
  phone: egyptianPhoneSchema,
})

function PhoneForm() {
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { phone: '' },
  })

  return (
    <form onSubmit={form.handleSubmit(() => undefined)}>
      <label htmlFor="phone">phone</label>
      <input id="phone" {...form.register('phone')} />
      <button type="submit">save</button>
      {form.formState.errors.phone ? <p role="alert">invalid_phone</p> : null}
    </form>
  )
}

describe('phone form', () => {
  it('rejects a number that is not an Egyptian mobile', async () => {
    const user = userEvent.setup()
    render(<PhoneForm />)
    await user.type(screen.getByLabelText('phone'), '12345')
    await user.click(screen.getByRole('button', { name: 'save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid_phone')
  })
})
