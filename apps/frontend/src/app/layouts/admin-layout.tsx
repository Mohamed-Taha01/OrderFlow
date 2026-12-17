import type { LucideIcon } from 'lucide-react'
import { LogOutIcon } from 'lucide-react'
import { NavLink, Outlet } from 'react-router'
import type { Me } from '@orderflow/shared'
import { BrandMark } from '@/components/brand-mark'
import { LocaleSwitch } from '@/components/locale-switch'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useSignOut } from '@/features/admin/auth/api'
import { messages } from '@/lib/messages'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'

export interface AdminNavItem {
  to: string
  label: string
  icon: LucideIcon
}

/**
 * The store's admin. On wide screens a sidebar at the start holds the store,
 * navigation and the account; on phones a top bar and a row of links do.
 */
export function AdminLayout({
  membership,
  email,
  nav,
}: {
  membership: NonNullable<Me['membership']>
  email: string
  nav: AdminNavItem[]
}) {
  const locale = useUiStore((state) => state.locale)
  const copy = messages(locale)
  const signOut = useSignOut()
  const role = membership.isOwner ? copy.owner : copy.member

  const links = (compact: boolean) =>
    nav.map(({ to, label, icon: Icon }) => (
      <NavLink
        key={to}
        to={to}
        end={to === '/'}
        className={({ isActive }) =>
          cn(
            'flex items-center gap-2.5 rounded-lg text-sm font-medium transition-colors',
            compact ? 'px-3 py-1.5' : 'px-3 py-2',
            isActive
              ? 'bg-sidebar-accent text-sidebar-accent-foreground'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
          )
        }
      >
        <Icon className="size-4" aria-hidden />
        {label}
      </NavLink>
    ))

  const signOutButton = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={signOut.isPending}
      onClick={() => signOut.mutate()}
    >
      <LogOutIcon className="rtl:-scale-x-100" aria-hidden />
      {copy.signOut}
    </Button>
  )

  return (
    <div className="min-h-svh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-svh flex-col border-e bg-sidebar lg:flex">
        <div className="px-5 py-5">
          <BrandMark />
        </div>
        <div className="mx-3 flex items-center gap-3 rounded-xl border bg-background p-3">
          <StoreAvatar name={membership.storeName} />
          <div className="grid min-w-0 gap-0.5">
            <span className="truncate text-sm font-semibold">{membership.storeName}</span>
            <Badge variant="secondary">{role}</Badge>
          </div>
        </div>
        <nav aria-label={copy.navigation} className="mt-6 grid gap-1 px-3">
          {links(false)}
        </nav>
        <div className="mt-auto grid gap-2 border-t p-3">
          <bdi dir="ltr" className="truncate px-2 text-xs text-muted-foreground" title={email}>
            {email}
          </bdi>
          <div className="flex items-center justify-between gap-2">
            {signOutButton}
            <LocaleSwitch />
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-10 border-b bg-background/90 backdrop-blur lg:hidden">
        <div className="flex items-center gap-3 px-4 py-3">
          <StoreAvatar name={membership.storeName} />
          <div className="grid min-w-0 gap-0.5">
            <span className="truncate text-sm font-semibold">{membership.storeName}</span>
            <Badge variant="secondary">{role}</Badge>
          </div>
          <div className="ms-auto flex items-center gap-1">
            <LocaleSwitch />
            {signOutButton}
          </div>
        </div>
        <nav aria-label={copy.navigation} className="flex gap-1 overflow-x-auto px-3 pb-2">
          {links(true)}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
        <Outlet />
      </main>
    </div>
  )
}

/** The store's first letter in a tile, until stores have logos. */
function StoreAvatar({ name }: { name: string }) {
  return (
    <span
      className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-sm font-semibold text-primary"
      aria-hidden
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  )
}
