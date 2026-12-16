import { CheckCircle2Icon } from 'lucide-react'
import { Outlet } from 'react-router'
import { BrandMark } from '@/components/brand-mark'
import { LocaleSwitch } from '@/components/locale-switch'
import { Button } from '@/components/ui/button'
import { useMe, useSignOut } from '@/features/admin/auth/api'
import { messages } from '@/lib/messages'
import { useUiStore } from '@/stores/ui-store'

/**
 * Sign-in, registration and the emailed-link pages. On wide screens a brand
 * panel sits at the start and the form at the end; on phones only the form.
 * A signed-in person here (confirming the email, creating the store) can sign out.
 */
export function AuthLayout() {
  const copy = messages(useUiStore((state) => state.locale))
  const me = useMe()
  const signOut = useSignOut()

  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <aside className="relative hidden overflow-hidden bg-primary p-10 text-primary-foreground lg:flex lg:flex-col">
        <div
          className="pointer-events-none absolute -end-24 -top-24 size-96 rounded-full bg-primary-foreground/10 blur-3xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-32 -start-16 size-96 rounded-full bg-primary-foreground/5 blur-3xl"
          aria-hidden
        />
        <BrandMark inverted className="relative text-lg" />
        <div className="relative my-auto grid max-w-md gap-8">
          <p className="text-3xl leading-snug font-semibold text-balance">{copy.brand.headline}</p>
          <ul className="grid gap-4">
            {copy.brand.points.map((point) => (
              <li key={point} className="flex items-start gap-3 text-primary-foreground/85">
                <CheckCircle2Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-primary-foreground/60">{copy.tagline}</p>
      </aside>

      <div className="flex min-h-svh flex-col">
        <header className="flex items-center justify-between gap-2 px-6 py-4">
          <BrandMark className="lg:invisible" />
          <div className="flex items-center gap-2">
            <LocaleSwitch />
            {me.data ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={signOut.isPending}
                onClick={() => signOut.mutate()}
              >
                {copy.signOut}
              </Button>
            ) : null}
          </div>
        </header>
        {/* Larger fields and buttons for the forms here, and a title that leads. */}
        <main className="flex flex-1 items-start justify-center px-4 pt-6 pb-12 sm:items-center sm:pt-0 [&_[data-slot=button][type=submit]]:h-10 [&_[data-slot=card-title]]:text-xl [&_[data-slot=card]]:shadow-sm [&_[data-slot=input]]:h-10 [&_[data-slot=card]]:[--card-spacing:--spacing(6)]">
          <div className="w-full max-w-md">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
