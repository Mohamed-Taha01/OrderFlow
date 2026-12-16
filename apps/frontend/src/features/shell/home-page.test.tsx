import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers'
import { queryClient } from '@/lib/query-client'
import { useUiStore } from '@/stores/ui-store'
import { HomePage } from './home-page'

function renderHome() {
  return render(
    <AppProviders>
      <HomePage />
    </AppProviders>,
  )
}

describe('HomePage', () => {
  beforeEach(() => {
    localStorage.clear()
    useUiStore.setState({ locale: 'ar' })
    queryClient.clear()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
      }),
    )
  })

  it('starts in Arabic and switches to English', async () => {
    const user = userEvent.setup()
    renderHome()

    expect(
      screen.getByText('تشغيل الطلبات والمخزون من مكان واحد'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'English' }))

    expect(
      screen.getByText('Orders and inventory in one place'),
    ).toBeInTheDocument()
    expect(document.documentElement.dir).toBe('ltr')
  })
})
