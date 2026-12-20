import type { Me, PermissionKey } from '@orderflow/shared'
import { describe, expect, it } from 'vitest'
import { adminNav } from './admin-nav'

const member = (permissions: PermissionKey[], isOwner = false): NonNullable<Me['membership']> => ({
  storeId: 's',
  storeName: 'رن إكس',
  slug: 'runx',
  storeCode: 'RUNX',
  isOwner,
  permissions,
})

const paths = (membership: NonNullable<Me['membership']>) => adminNav(membership, 'en').map((item) => item.to)

describe('adminNav (specs/011-daily-dashboard FR-017)', () => {
  it('always starts with the dashboard', () => {
    const nav = adminNav(member([]), 'en')
    expect(nav[0]).toMatchObject({ to: '/', label: 'Dashboard' })
    expect(adminNav(member([]), 'ar')[0].label).toBe('لوحة التحكم')
  })

  it('shows Settings only with settings.manage, at the end', () => {
    expect(paths(member([]))).not.toContain('/settings')
    expect(paths(member(['orders.confirm', 'catalog.manage']))).not.toContain('/settings')
    const nav = adminNav(member(['settings.manage']), 'en')
    expect(nav.at(-1)).toMatchObject({ to: '/settings', label: 'Settings' })
  })

  it('gives the owner Settings after the team', () => {
    expect(paths(member([], true)).slice(-2)).toEqual(['/members', '/settings'])
  })
})
