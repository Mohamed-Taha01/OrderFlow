import { BanknoteIcon, CheckIcon, CopyIcon, PackageSearchIcon, ReceiptTextIcon, ShoppingBagIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { IconBadge } from '@/components/icon-badge'
import { Button } from '@/components/ui/button'
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { storePath } from '@/lib/store-address'
import { useUiStore } from '@/stores/ui-store'
import { CartLines } from './components/cart-lines'
import { CheckoutSteps } from './components/checkout-steps'
import { OrderSummary } from './components/order-summary'
import { readLastOrder } from './last-order'
import { checkoutMessages } from './messages'

/**
 * The confirmation (US2): the order number, the lines, the totals, cash on
 * delivery, and that the store will call. Read from this device's receipt
 * only, so it survives a reload and shows nothing on another device
 * (research.md R11, FR-026).
 */
export function OrderPlacedPage({ slug, home }: { slug: string; home: string }) {
  const locale = useUiStore((state) => state.locale)
  const t = checkoutMessages(locale)
  const [order] = useState(() => readLastOrder(slug))
  const [copied, setCopied] = useState(false)

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // No clipboard (an old browser or a blocked permission): the number stays on screen to copy by hand.
    }
  }

  useEffect(() => {
    document.title = order ? `${t.placedTitle} · ${order.orderNumber}` : t.noOrder
  }, [order, t.placedTitle, t.noOrder])

  if (!order) {
    return (
      <div className="mx-auto grid max-w-md justify-items-center rounded-2xl border border-dashed bg-card px-6 py-16 text-center">
        <IconBadge>
          <ReceiptTextIcon aria-hidden />
        </IconBadge>
        <h1 className="text-xl font-semibold tracking-tight">{t.noOrder}</h1>
        <p className="mt-2 text-muted-foreground">{t.noOrderHint}</p>
        <Button asChild className="mt-6">
          <Link to={home}>{t.backToStore}</Link>
        </Button>
      </div>
    )
  }

  const lines = order.lines.map((line, index) => ({
    variantId: `line-${index}`,
    productId: null,
    name: line.name,
    size: line.size,
    color: line.color,
    imageUrl: null,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    lineTotal: line.lineTotal,
    stock: null,
    problem: null,
  }))

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6">
      <div className="justify-self-center">
        <CheckoutSteps current={2} locale={locale} t={t} />
      </div>

      <section className="overflow-hidden rounded-3xl border bg-card shadow-xs">
        <div className="grid justify-items-center gap-2 bg-gradient-to-b from-emerald-500/10 to-transparent px-5 pt-7 pb-5 text-center sm:px-8 sm:pt-10 sm:pb-6">
          <span className="mb-1 flex size-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg ring-[6px] shadow-emerald-500/20 ring-emerald-500/10 sm:mb-2 sm:size-16 sm:ring-8">
            <CheckIcon className="size-7 sm:size-8" strokeWidth={3} aria-hidden />
          </span>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t.placedTitle}</h1>
          <p className="max-w-md text-sm leading-relaxed text-balance text-muted-foreground sm:text-base">{t.placedHint}</p>
        </div>
        <dl className="grid grid-cols-2 gap-px border-t bg-border sm:grid-cols-3">
          <div className="col-span-2 grid content-center gap-1 bg-card px-5 py-4 sm:col-span-1">
            <dt className="text-xs text-muted-foreground">{t.orderNumber}</dt>
            <dd className="flex items-center justify-between gap-2">
              <span className="font-mono text-lg font-semibold tracking-wider" dir="ltr" data-testid="order-number">
                {order.orderNumber}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="shrink-0"
                aria-label={copied ? t.copied : t.copyNumber}
                onClick={() => void copy(order.orderNumber)}
              >
                {copied ? <CheckIcon className="text-emerald-600" aria-hidden /> : <CopyIcon aria-hidden />}
              </Button>
            </dd>
          </div>
          <div className="grid content-center gap-1 bg-card px-4 py-4 sm:px-5">
            <dt className="text-xs text-muted-foreground">{t.orderDate}</dt>
            <dd className="text-sm font-medium sm:text-base">{formatDateTime(order.createdAt, locale)}</dd>
          </div>
          <div className="grid content-center gap-1 bg-card px-4 py-4 sm:px-5">
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <BanknoteIcon className="size-3.5" aria-hidden />
              {t.dueOnDelivery}
            </dt>
            <dd className="text-lg font-bold text-primary-text tabular-nums">{formatMoney(order.total, locale)}</dd>
          </div>
        </dl>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="grid gap-5 rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
          <h2 className="font-semibold">{t.nextTitle}</h2>
          <ol className="grid">
            {t.next.map((step, index) => {
              const last = index === t.next.length - 1
              return (
                <li key={step.title} className="relative flex gap-4 pb-6 last:pb-0">
                  {last ? null : <span className="absolute start-4 top-9 bottom-1 w-px -translate-x-1/2 bg-border rtl:translate-x-1/2" aria-hidden />}
                  <span
                    className={
                      index === 0
                        ? 'flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground ring-4 ring-primary/15 tabular-nums'
                        : 'flex size-8 shrink-0 items-center justify-center rounded-full border bg-background text-sm font-semibold text-muted-foreground tabular-nums'
                    }
                    aria-hidden
                  >
                    {formatNumber(index + 1, locale)}
                  </span>
                  <div className="grid gap-0.5 pt-1">
                    <p className="flex items-center gap-2 font-medium">
                      {step.title}
                      {index === 0 ? (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[0.7rem] font-semibold text-primary-text">{t.nowLabel}</span>
                      ) : null}
                    </p>
                    <p className="text-sm text-muted-foreground">{step.hint}</p>
                  </div>
                </li>
              )
            })}
          </ol>
        </section>

        <section className="grid gap-2 rounded-2xl border bg-card p-5 shadow-xs sm:p-6" aria-label={t.summary}>
          <h2 className="font-semibold">{t.summary}</h2>
          <CartLines lines={lines} home={home} locale={locale} t={t} />
          <OrderSummary totals={order} pieces={order.lines.reduce((sum, line) => sum + line.quantity, 0)} locale={locale} t={t} />
        </section>
      </div>

      <div className="flex flex-col justify-center gap-3 sm:flex-row">
        <Button asChild size="lg" className="h-12 w-full px-8 text-base sm:h-11 sm:w-auto">
          <Link to={home}>
            <ShoppingBagIcon aria-hidden />
            {t.continueShopping}
          </Link>
        </Button>
        <Button asChild size="lg" variant="outline" className="h-12 w-full px-8 text-base sm:h-11 sm:w-auto">
          <Link to={`${storePath(home, 'track')}?number=${encodeURIComponent(order.orderNumber)}`}>
            <PackageSearchIcon aria-hidden />
            {t.trackOrder}
          </Link>
        </Button>
      </div>
    </div>
  )
}
