import type { PublicStore } from '@orderflow/shared'
import { type CSSProperties, type ReactNode, useEffect } from 'react'
import { Link } from 'react-router'
import { LocaleSwitch } from '@/components/locale-switch'
import { PageError, PageLoading } from '@/components/page-state'
import { usePublicStore } from '@/features/storefront/store/api'
import { catalogMessages } from '@/features/storefront/catalog/messages'
import { StoreNotFound } from '@/features/storefront/store/store-page'
import { brandTheme } from '@/lib/brand-color'
import { formatYear } from '@/lib/format'
import { storefrontLocaleFor, useUiStore } from '@/stores/ui-store'

/** The logo, or the first letter of the name when there is none (FR-004). */
function StoreMark({ store }: { store: PublicStore }) {
  if (store.logoUrl) {
    return <img src={store.logoUrl} alt="" className="size-10 rounded-xl border bg-background object-contain p-0.5" />
  }
  return (
    <span
      className="flex size-10 items-center justify-center rounded-xl bg-primary text-base font-semibold text-primary-foreground shadow-sm"
      aria-hidden
    >
      {store.name.trim().charAt(0).toUpperCase()}
    </span>
  )
}

/**
 * Every storefront page's frame (specs/004-storefront research.md R9, R10):
 * the store's identity and color, its language on this device, and the
 * "store not found" page for an unknown or disabled store.
 */
export function StorefrontLayout({ slug, home, children }: { slug: string; home: string; children: ReactNode }) {
  const store = usePublicStore(slug)
  const setStorefrontLocale = useUiStore((state) => state.setStorefrontLocale)
  const locale = useUiStore((state) => state.locale)
  const t = catalogMessages(locale)
  const showLocale = useUiStore((state) => state.showLocale)

  const defaultLanguage = store.data?.defaultLanguage
  useEffect(() => {
    if (defaultLanguage) showLocale(storefrontLocaleFor(slug, defaultLanguage))
  }, [slug, defaultLanguage, showLocale])

  const name = store.data?.name
  useEffect(() => {
    if (name) document.title = name
  }, [name])

  if (store.isPending) return <PageLoading />
  if (store.isError) return <PageError onRetry={() => void store.refetch()} />
  if (!store.data) return <StoreNotFound />

  const theme = brandTheme(store.data.primaryColor)
  const style = theme
    ? ({ '--primary': theme.primary, '--primary-foreground': theme.primaryForeground } as CSSProperties)
    : undefined

  const year = formatYear(locale)

  return (
    <div className="flex min-h-svh flex-col bg-background" style={style}>
      <div className="h-1 bg-primary" aria-hidden />
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            to={home}
            className="flex min-w-0 items-center gap-3 rounded-lg text-lg font-semibold tracking-tight focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <StoreMark store={store.data} />
            <span className="truncate">{store.data.name}</span>
          </Link>
          <LocaleSwitch onChange={(next) => setStorefrontLocale(slug, next)} />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      <footer className="mt-12 border-t bg-muted/40">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <p>{t.rights(year, store.data.name)}</p>
          <p className="text-xs">{t.poweredBy}</p>
        </div>
      </footer>
    </div>
  )
}
