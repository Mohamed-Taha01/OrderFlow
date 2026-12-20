import { type PublicStore, whatsappLink } from '@orderflow/shared'
import { type CSSProperties, type ReactNode, useEffect, useId, useState } from 'react'
import {
  BanknoteIcon,
  ChevronLeftIcon,
  MailIcon,
  MapPinIcon,
  MessageCircleIcon,
  PhoneCallIcon,
  PhoneIcon,
  ShoppingBagIcon,
  TruckIcon,
} from 'lucide-react'
import { Link } from 'react-router'
import { LocaleSwitch } from '@/components/locale-switch'
import { PageError, PageLoading } from '@/components/page-state'
import { usePublicStore } from '@/features/storefront/store/api'
import { catalogMessages, type CatalogMessages } from '@/features/storefront/catalog/messages'
import { StoreNotFound } from '@/features/storefront/store/store-page'
import { brandTheme } from '@/lib/brand-color'
import { formatNumber, formatYear } from '@/lib/format'
import { storePath } from '@/lib/store-address'
import { cn } from '@/lib/utils'
import { useCartCount } from '@/stores/cart-store'
import { storefrontLocaleFor, useUiStore } from '@/stores/ui-store'

/** The logo, or the first letter of the name when there is none (FR-004). */
function StoreMark({ store }: { store: PublicStore }) {
  if (store.logoUrl) {
    return <img src={store.logoUrl} alt="" className="size-9 rounded-xl border bg-background object-contain p-0.5 sm:size-11" />
  }
  return (
    <span
      className="flex size-9 items-center justify-center rounded-xl bg-primary text-base font-semibold text-primary-foreground shadow-sm sm:size-11"
      aria-hidden
    >
      {store.name.trim().charAt(0).toUpperCase()}
    </span>
  )
}

/** The cart, with how many pieces it holds (specs/005-storefront-checkout US1-1). The word shows from a tablet up. */
function CartLink({ slug, home, t }: { slug: string; home: string; t: CatalogMessages }) {
  const count = useCartCount(slug)
  const locale = useUiStore((state) => state.locale)
  const shown = formatNumber(count, locale)
  return (
    <Link
      to={storePath(home, 'cart')}
      aria-label={t.cartLabel(shown)}
      className="relative inline-flex h-10 items-center justify-center gap-2 rounded-full border bg-background px-3 text-sm max-sm:w-10 max-sm:px-0 font-medium shadow-xs transition-colors hover:border-foreground/20 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-4"
    >
      <ShoppingBagIcon className="size-5" aria-hidden />
      <span className="hidden sm:inline" aria-hidden>
        {t.cart}
      </span>
      {count > 0 ? (
        <span
          className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[0.7rem] font-semibold text-primary-foreground tabular-nums max-sm:absolute max-sm:-end-1.5 max-sm:-top-1.5"
          data-testid="cart-count"
          aria-hidden
        >
          {shown}
        </span>
      ) : null}
    </Link>
  )
}

/**
 * A thin strip in the store's colour with what every order gets. A phone has
 * room for one at a time, so they take turns there.
 */
function AnnouncementBar({ t }: { t: CatalogMessages }) {
  const items = [
    { icon: BanknoteIcon, text: t.perks.cod },
    { icon: TruckIcon, text: t.perks.delivery },
    { icon: PhoneCallIcon, text: t.perks.confirm },
  ]
  const [current, setCurrent] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setCurrent((index) => (index + 1) % 3), 3500)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <div className="bg-primary text-primary-foreground">
      <ul
        aria-label={t.perks.label}
        className="mx-auto flex h-9 w-full max-w-6xl items-center justify-center gap-6 overflow-hidden px-4 text-xs font-medium sm:px-6"
      >
        {items.map(({ icon: Icon, text }, index) => (
          <li
            // The shown item remounts on its turn, so its fade plays again.
            key={index === current ? `${text}-shown` : text}
            className={cn(
              'items-center gap-1.5 sm:flex',
              index === current
                ? 'flex max-sm:animate-in max-sm:duration-500 max-sm:fade-in max-sm:slide-in-from-bottom-1 motion-reduce:animate-none'
                : 'hidden',
            )}
          >
            <Icon className="size-3.5 opacity-90" aria-hidden />
            {text}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * How a customer reaches the store (specs/012-release-candidate R7, FR-011):
 * a call and a WhatsApp chat from the one phone, then the email and the
 * address when the owner set them. No phone, no block.
 */
function StoreContact({ store, t }: { store: PublicStore; t: CatalogMessages }) {
  const titleId = useId()
  if (!store.contactPhone) return null
  const row = 'flex items-center gap-2.5 text-sm text-muted-foreground'
  const link = `${row} transition-colors hover:text-foreground`
  const icon = 'flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary-text'
  return (
    <section aria-labelledby={titleId} className="grid content-start gap-3">
      <h2 id={titleId} className="text-sm font-semibold">
        {t.contact.title}
      </h2>
      <ul className="grid gap-2.5">
        <li>
          <a href={`tel:${store.contactPhone}`} className={link}>
            <span className={icon}>
              <PhoneIcon className="size-3.5" aria-hidden />
            </span>
            <span>
              <span className="sr-only">{t.contact.call} </span>
              <span dir="ltr">{store.contactPhone}</span>
            </span>
          </a>
        </li>
        <li>
          <a href={whatsappLink(store.contactPhone)} target="_blank" rel="noopener noreferrer" className={link}>
            <span className={icon}>
              <MessageCircleIcon className="size-3.5" aria-hidden />
            </span>
            {t.contact.whatsapp}
          </a>
        </li>
        {store.contactEmail ? (
          <li>
            <a href={`mailto:${store.contactEmail}`} className={link}>
              <span className={icon}>
                <MailIcon className="size-3.5" aria-hidden />
              </span>
              <span className="sr-only">{t.contact.email} </span>
              <span dir="ltr" className="truncate">
                {store.contactEmail}
              </span>
            </a>
          </li>
        ) : null}
        {store.contactAddress ? (
          <li className={row}>
            <span className={icon}>
              <MapPinIcon className="size-3.5" aria-label={t.contact.address} />
            </span>
            <span>{store.contactAddress}</span>
          </li>
        ) : null}
      </ul>
    </section>
  )
}

/** The store's name and a line about it, how to reach it, where to shop, what every order gets, and the rights. */
function StoreFooter({ store, slug, home, t, year }: { store: PublicStore; slug: string; home: string; t: CatalogMessages; year: string }) {
  const count = useCartCount(slug)
  const locale = useUiStore((state) => state.locale)
  const perks = [
    { icon: BanknoteIcon, text: t.perks.cod },
    { icon: TruckIcon, text: t.perks.delivery },
    { icon: PhoneCallIcon, text: t.perks.confirm },
  ]
  // On a phone the shop links are two buttons a thumb can hit and the
  // perks are three small tiles; from `sm` they are plain columns again.
  const link =
    'text-sm text-muted-foreground transition-colors hover:text-foreground max-sm:flex max-sm:h-11 max-sm:items-center max-sm:justify-between max-sm:rounded-xl max-sm:border max-sm:bg-background max-sm:px-3.5 max-sm:font-medium max-sm:text-foreground'
  return (
    <footer className="mt-12 border-t bg-card sm:mt-16">
      <div
        className={cn(
          'mx-auto grid w-full max-w-6xl gap-7 px-4 py-8 sm:grid-cols-2 sm:gap-10 sm:px-6 sm:py-12',
          store.contactPhone ? 'lg:grid-cols-[2fr_1.25fr_1fr_1.5fr]' : 'lg:grid-cols-[2fr_1fr_1.5fr]',
        )}
      >
        <div className="grid content-start gap-3 max-sm:justify-items-center max-sm:text-center sm:col-span-2 sm:gap-4 lg:col-span-1">
          <div className="flex items-center gap-3">
            <StoreMark store={store} />
            <p className="text-lg font-bold tracking-tight">{store.name}</p>
          </div>
          <p className="max-w-sm text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
            {store.description ?? t.footerAbout}
          </p>
        </div>
        <StoreContact store={store} t={t} />
        <nav aria-label={t.footerShop} className="grid content-start gap-3">
          <h2 className="text-sm font-semibold max-sm:sr-only">{t.footerShop}</h2>
          <ul className="grid gap-2.5 max-sm:grid-cols-2">
            <li>
              <Link to={home} className={link}>
                {t.allProducts}
                <ChevronLeftIcon className="size-4 text-muted-foreground sm:hidden ltr:rotate-180" aria-hidden />
              </Link>
            </li>
            <li>
              <Link to={storePath(home, 'cart')} className={link}>
                <span>
                  {t.cart}
                  {count > 0 ? <span className="ms-1.5 tabular-nums">({formatNumber(count, locale)})</span> : null}
                </span>
                <ChevronLeftIcon className="size-4 text-muted-foreground sm:hidden ltr:rotate-180" aria-hidden />
              </Link>
            </li>
            <li>
              <Link to={storePath(home, 'track')} className={link}>
                {t.trackOrder}
                <ChevronLeftIcon className="size-4 text-muted-foreground sm:hidden ltr:rotate-180" aria-hidden />
              </Link>
            </li>
          </ul>
        </nav>
        <div className="grid content-start gap-3">
          <h2 className="text-sm font-semibold max-sm:sr-only">{t.perks.label}</h2>
          <ul className="grid gap-2.5 max-sm:grid-cols-3 max-sm:gap-2">
            {perks.map(({ icon: Icon, text }) => (
              <li
                key={text}
                className="flex items-center gap-2.5 text-sm text-muted-foreground max-sm:flex-col max-sm:gap-2 max-sm:rounded-xl max-sm:bg-muted/50 max-sm:px-2 max-sm:py-3 max-sm:text-center max-sm:text-xs max-sm:leading-snug"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary-text max-sm:size-9">
                  <Icon className="size-3.5 max-sm:size-4" aria-hidden />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="border-t bg-muted/40">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-1 px-4 py-4 text-xs text-muted-foreground sm:flex-row sm:gap-2 sm:px-6 sm:py-5">
          <p>{t.rights(year, store.name)}</p>
          <p className="max-sm:text-muted-foreground/80">{t.poweredBy}</p>
        </div>
      </div>
    </footer>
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
    ? ({
        '--primary': theme.primary,
        '--primary-foreground': theme.primaryForeground,
        '--primary-text': theme.primaryText,
      } as CSSProperties)
    : undefined

  const year = formatYear(locale)

  return (
    <div className="flex min-h-svh flex-col bg-background" style={style}>
      <AnnouncementBar t={t} />
      <header className="sticky top-0 z-20 border-b bg-background/85 shadow-xs backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:h-[4.5rem] sm:px-6">
          <Link
            to={home}
            className="flex min-w-0 items-center gap-2.5 rounded-lg text-base font-bold tracking-tight sm:gap-3 sm:text-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <StoreMark store={store.data} />
            <span className="truncate">{store.data.name}</span>
          </Link>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <LocaleSwitch
              onChange={(next) => setStorefrontLocale(slug, next)}
              className="h-10 rounded-full px-3 text-muted-foreground hover:text-foreground max-sm:size-10 max-sm:px-0"
              short
            />
            <CartLink slug={slug} home={home} t={t} />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      <StoreFooter store={store.data} slug={slug} home={home} t={t} year={year} />
    </div>
  )
}
