import { ArrowLeftIcon, BanknoteIcon, PhoneCallIcon, ShieldCheckIcon, ShoppingBagIcon, TruckIcon } from 'lucide-react'
import { useEffect } from 'react'
import { Link } from 'react-router'
import { PageError } from '@/components/page-state'
import { Button } from '@/components/ui/button'
import { useBottomBarSpace } from '@/lib/bottom-bar'
import { formatMoney, formatNumber } from '@/lib/format'
import { storePath } from '@/lib/store-address'
import { useCartLines, useCartStore } from '@/stores/cart-store'
import { useUiStore } from '@/stores/ui-store'
import { useCartQuote } from './api'
import { CartLines } from './components/cart-lines'
import { CheckoutSteps } from './components/checkout-steps'
import { OrderSummary } from './components/order-summary'
import { checkoutMessages, type CheckoutMessages } from './messages'

/** Nothing in the cart yet: a way back to the products, and what ordering here gets. */
export function EmptyCart({ home, t }: { home: string; t: CheckoutMessages }) {
  const perks = [
    { icon: BanknoteIcon, text: t.emptyPerks.cod },
    { icon: TruckIcon, text: t.emptyPerks.delivery },
    { icon: PhoneCallIcon, text: t.emptyPerks.confirm },
  ]
  return (
    <section className="mx-auto w-full max-w-xl overflow-hidden rounded-3xl border bg-card text-center shadow-xs">
      <div className="grid justify-items-center px-5 pt-9 pb-7 sm:px-10 sm:pt-12 sm:pb-10">
        <div className="relative mb-5 flex size-28 items-center justify-center sm:mb-6 sm:size-32" aria-hidden>
          <span className="absolute inset-0 rounded-full bg-primary/5" />
          <span className="absolute inset-4 rounded-full bg-primary/10" />
          <span className="relative flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/25 sm:size-16">
            <ShoppingBagIcon className="size-7 sm:size-8" />
          </span>
          <span className="absolute top-3 end-2 size-3 rounded-full bg-primary/30" />
          <span className="absolute bottom-5 start-1 size-2 rounded-full bg-primary/40" />
        </div>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{t.emptyCart}</h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-balance text-muted-foreground sm:text-base">{t.emptyCartHint}</p>
        <Button asChild size="lg" className="mt-6 h-12 w-full px-6 text-base sm:mt-7 sm:h-11 sm:w-auto">
          <Link to={home}>
            {t.browse}
            <ArrowLeftIcon className="ltr:-scale-x-100" aria-hidden />
          </Link>
        </Button>
      </div>
      <ul className="grid grid-cols-3 gap-px border-t bg-border">
        {perks.map(({ icon: Icon, text }) => (
          <li
            key={text}
            className="flex flex-col items-center justify-center gap-1.5 bg-card px-2 py-3 text-center text-[0.7rem] leading-tight font-medium text-muted-foreground sm:flex-row sm:gap-2 sm:px-4 sm:py-3.5 sm:text-xs"
          >
            <Icon className="size-4 shrink-0 text-primary-text" aria-hidden />
            {text}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function CartSkeleton() {
  return (
    <div className="grid gap-4" aria-busy="true">
      {[0, 1].map((n) => (
        <div key={n} className="flex gap-4">
          <div className="size-20 animate-pulse rounded-xl bg-muted" />
          <div className="grid flex-1 content-start gap-2">
            <div className="h-5 w-1/2 animate-pulse rounded-full bg-muted" />
            <div className="h-4 w-1/3 animate-pulse rounded-full bg-muted" />
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * The cart (US1): each line priced by the store at this moment, with what
 * keeps it from checkout, and the totals from the same quote (FR-003).
 */
export function CartPage({ slug, home }: { slug: string; home: string }) {
  const locale = useUiStore((state) => state.locale)
  const t = checkoutMessages(locale)
  const lines = useCartLines(slug)
  const setQuantity = useCartStore((state) => state.setQuantity)
  const remove = useCartStore((state) => state.remove)
  const quote = useCartQuote(slug, lines)
  useBottomBarSpace(lines.length > 0 && quote.data !== undefined, 'lg')

  useEffect(() => {
    document.title = t.cartTitle
  }, [t.cartTitle])

  if (lines.length === 0) return <EmptyCart home={home} t={t} />
  if (quote.isPending) return <CartSkeleton />
  if (quote.isError || !quote.data) return <PageError onRetry={() => void quote.refetch()} />

  const data = quote.data
  const pieces = data.lines.reduce((sum, line) => sum + line.quantity, 0)
  return (
    <div className="grid gap-6">
      <CheckoutSteps current={0} locale={locale} t={t} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <section className="grid gap-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">{t.cartTitle}</h1>
            <span className="text-sm text-muted-foreground">{t.itemsCount(formatNumber(pieces, locale))}</span>
          </div>
          <div className="rounded-2xl border bg-card px-4 shadow-xs sm:px-5">
            <CartLines
              lines={data.lines}
              home={home}
              locale={locale}
              t={t}
              editable
              onQuantity={(variantId, quantity) => setQuantity(slug, variantId, quantity)}
              onRemove={(variantId) => remove(slug, variantId)}
            />
          </div>
          <Link
            to={home}
            className="inline-flex items-center gap-1.5 justify-self-start text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeftIcon className="size-4 rtl:-scale-x-100" aria-hidden />
            {t.continueShopping}
          </Link>
        </section>
        <aside className="grid gap-4 rounded-2xl border bg-card p-5 shadow-xs lg:sticky lg:top-24" aria-label={t.summary}>
          <h2 className="font-semibold">{t.summary}</h2>
          <OrderSummary totals={data} pieces={pieces} locale={locale} t={t} />
          {/* Below the two-column layout this is a bar fixed at the bottom of the screen. */}
          <div className="grid gap-2 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:border-t max-lg:bg-background/95 max-lg:px-4 max-lg:pt-3 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-lg:shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.18)] max-lg:backdrop-blur-md">
            {data.ready ? null : <p className="text-sm text-destructive max-lg:text-xs">{t.fixCart}</p>}
            <div className="flex items-center gap-3">
              <div className="grid shrink-0 lg:hidden" aria-hidden>
                <span className="text-xs text-muted-foreground">{t.total}</span>
                <span className="text-lg leading-tight font-bold text-primary-text tabular-nums">{formatMoney(data.total, locale)}</span>
              </div>
              {data.ready ? (
                <Button asChild size="lg" className="h-12 flex-1 text-base">
                  <Link to={storePath(home, 'checkout')}>{t.checkout}</Link>
                </Button>
              ) : (
                <Button size="lg" className="h-12 flex-1 text-base" disabled>
                  {t.checkout}
                </Button>
              )}
            </div>
          </div>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <ShieldCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t.payNothingNow}
          </p>
        </aside>
      </div>
    </div>
  )
}
