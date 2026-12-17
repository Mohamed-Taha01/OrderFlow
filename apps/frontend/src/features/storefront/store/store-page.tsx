import { SearchXIcon } from 'lucide-react'
import { IconBadge } from '@/components/icon-badge'
import { useUiStore } from '@/stores/ui-store'
import { storefrontMessages } from './messages'

/**
 * An unknown, malformed, or disabled store: the same page for all three
 * (specs/002 US6, specs/004 FR-002). No link: there is no store to go back to.
 */
export function StoreNotFound() {
  const t = storefrontMessages(useUiStore((state) => state.locale))
  return (
    <main className="flex min-h-svh items-center justify-center px-4 py-16">
      <div className="grid max-w-md justify-items-center text-center">
        <IconBadge tone="destructive">
          <SearchXIcon aria-hidden />
        </IconBadge>
        <h1 className="text-2xl font-semibold tracking-tight">{t.notFound}</h1>
        <p className="mt-3 text-muted-foreground">{t.notFoundHint}</p>
      </div>
    </main>
  )
}
