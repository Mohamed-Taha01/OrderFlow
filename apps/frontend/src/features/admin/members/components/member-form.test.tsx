import { PERMISSION_PRESETS } from '@orderflow/shared'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers'
import { useUiStore, type Locale } from '@/stores/ui-store'
import { memberMessages } from '../messages'
import { MemberForm, type MemberFormValues } from './member-form'

function renderForm(locale: Locale = 'ar') {
  useUiStore.setState({ locale })
  const onSubmit = vi.fn<(values: MemberFormValues) => void>()
  render(
    <AppProviders>
      <MemberForm withEmail pending={false} onSubmit={onSubmit} />
    </AppProviders>,
  )
  return { onSubmit, user: userEvent.setup(), t: memberMessages(locale) }
}

function checked(): string[] {
  return screen
    .getAllByRole('checkbox')
    .filter((box) => box.getAttribute('aria-checked') === 'true')
    .map((box) => box.id.replace('perm-', ''))
}

describe('MemberForm', () => {
  it('the moderator preset ticks exactly its keys', async () => {
    const { user, t } = renderForm()
    await user.selectOptions(screen.getByLabelText(t.preset), 'moderator')
    expect(checked().sort()).toEqual([...PERMISSION_PRESETS.moderator].sort())
  })

  it('a box can be unticked after the preset, and the saved set follows it', async () => {
    const { user, t, onSubmit } = renderForm()
    await user.type(screen.getByLabelText(t.email), 'staff@example.com')
    await user.selectOptions(screen.getByLabelText(t.preset), 'moderator')
    await user.click(screen.getByLabelText(t.keys['orders.cancel']))
    await user.click(screen.getByRole('button', { name: t.save }))

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit.mock.calls[0][0]).toEqual({
      email: 'staff@example.com',
      permissions: PERMISSION_PRESETS.moderator.filter((key) => key !== 'orders.cancel'),
    })
  })

  it('never pre-ticks review, whatever the preset', async () => {
    const { user, t } = renderForm()
    for (const preset of ['manager', 'moderator', 'fulfillment', 'shipping']) {
      await user.selectOptions(screen.getByLabelText(t.preset), preset)
      expect(checked()).not.toContain('fulfillment.review')
    }
  })

  it('locks the owner-only box', () => {
    const { t } = renderForm()
    expect(screen.getByRole('checkbox', { name: new RegExp(t.keys['members.manage']) })).toBeDisabled()
  })

  it.each([
    ['ar', 'rtl'],
    ['en', 'ltr'],
  ] as const)('lays out in %s as %s, with every area labelled', (locale, dir) => {
    const { t } = renderForm(locale)
    expect(document.documentElement.dir).toBe(dir)
    expect(screen.getAllByRole('checkbox')).toHaveLength(17)
    for (const area of Object.values(t.areas)) {
      const group = screen.getByRole('group', { name: area })
      expect(within(group).getAllByRole('checkbox').length).toBeGreaterThan(0)
    }
  })
})
