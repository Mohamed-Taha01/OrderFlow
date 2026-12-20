import type { Me, PermissionKey } from '@orderflow/shared'
import { PREPARATION_PERMISSION_KEYS } from '@orderflow/shared'
import {
  ClipboardCheckIcon,
  ClipboardListIcon,
  FolderTreeIcon,
  LayoutDashboardIcon,
  PackageCheckIcon,
  PackageIcon,
  PackageOpenIcon,
  SettingsIcon,
  UsersIcon,
} from 'lucide-react'
import { fulfillmentMessages } from '@/features/admin/fulfillment/messages'
import { memberMessages } from '@/features/admin/members/messages'
import { orderMessages } from '@/features/admin/orders/messages'
import { productMessages } from '@/features/admin/products/messages'
import { settingsMessages } from '@/features/admin/settings/messages'
import { messages } from '@/lib/messages'
import type { Locale } from '@/stores/ui-store'
import type { AdminNavItem } from './layouts/admin-layout'

/**
 * The admin navigation for this member. It only spares people links they
 * cannot use; the API checks every request anyway.
 */
export function adminNav(membership: NonNullable<Me['membership']>, locale: Locale): AdminNavItem[] {
  const copy = messages(locale)
  const nav: AdminNavItem[] = [
    { to: '/', label: copy.home, icon: LayoutDashboardIcon },
    { to: '/orders', label: orderMessages(locale).nav.orders, icon: ClipboardListIcon },
    { to: '/products', label: productMessages(locale).nav.products, icon: PackageIcon },
    { to: '/categories', label: productMessages(locale).nav.categories, icon: FolderTreeIcon },
  ]
  // specs/008-ready-list-picking: the ready list is the preparers' work list.
  const can = (key: PermissionKey) => membership.isOwner || membership.permissions.includes(key)
  const fulfillmentNav: AdminNavItem[] = []
  if (can('fulfillment.pick')) {
    fulfillmentNav.push({ to: '/fulfillment', label: fulfillmentMessages(locale).nav.ready, icon: ClipboardCheckIcon })
  }
  // specs/009-fulfillment-close FR-032: reviewers, packers, and resolvers work from this list.
  if (PREPARATION_PERMISSION_KEYS.some(can)) {
    fulfillmentNav.push({ to: '/preparation', label: fulfillmentMessages(locale).nav.inProgress, icon: PackageOpenIcon })
  }
  nav.splice(2, 0, ...fulfillmentNav)
  const canReceive = membership.isOwner || membership.permissions.includes('inventory.receive')
  if (canReceive) {
    nav.push({ to: '/stock/receipts/new', label: productMessages(locale).nav.receipt, icon: PackageCheckIcon })
  }
  // FR-016: the team page is the owner's alone; the API refuses anyone else anyway.
  if (membership.isOwner) {
    nav.push({ to: '/members', label: memberMessages(locale).title, icon: UsersIcon })
  }
  // specs/011-daily-dashboard FR-017: the store settings need settings.manage.
  if (can('settings.manage')) {
    nav.push({ to: '/settings', label: settingsMessages(locale).title, icon: SettingsIcon })
  }
  return nav
}
