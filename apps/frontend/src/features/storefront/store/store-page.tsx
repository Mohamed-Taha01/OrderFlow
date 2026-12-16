import { SearchXIcon, ShoppingBagIcon } from 'lucide-react'
import { useEffect } from 'react'
import { IconBadge } from '@/components/icon-badge'
import { LocaleSwitch } from '@/components/locale-switch'
import { PageError, PageLoading } from '@/components/page-state'
import { useUiStore } from '@/stores/ui-store'
import { usePublicStore } from './api'
import { storefrontMessages } from './messages'

/**
 * The storefront's front door: the store the address names, or "not found"
 * (US6). The catalog arrives in week 4 (plan.md §18).
 */
export function StorePage({ slug }: { slug: string }) {
  const locale = useUiStore((state) => state.locale)
  const t = storefrontMessages(locale)
  const store = usePublicStore(slug)

  useEffect(() => {
    if (store.data) document.title = store.data.name
  }, [store.data])

  if (store.isPending) return <PageLoading />
  if (store.isError) return <PageError onRetry={() => void store.refetch()} />

  const name = store.data?.name
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b bg-background">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-4 py-4">
          <span className="flex items-center gap-2 font-semibold">
            {name ? (
              <span
                className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm text-primary-foreground"
                aria-hidden
              >
                {name.trim().charAt(0).toUpperCase()}
              </span>
            ) : null}
            {name ?? 'OrderFlow'}
          </span>
          <LocaleSwitch />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="grid max-w-md justify-items-center text-center">
          {store.data ? (
            <>
              <IconBadge>
                <ShoppingBagIcon aria-hidden />
              </IconBadge>
              <h1 className="text-3xl font-semibold tracking-tight">{store.data.name}</h1>
              <p className="mt-3 text-muted-foreground">{t.soon}</p>
            </>
          ) : (
            <>
              <IconBadge tone="destructive">
                <SearchXIcon aria-hidden />
              </IconBadge>
              <h1 className="text-2xl font-semibold tracking-tight">{t.notFound}</h1>
              <p className="mt-3 text-muted-foreground">{t.notFoundHint}</p>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
