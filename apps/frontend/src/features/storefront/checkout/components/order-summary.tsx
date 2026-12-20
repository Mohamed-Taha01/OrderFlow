import { BanknoteIcon, TruckIcon } from 'lucide-react'
import { formatMoney, formatNumber } from '@/lib/format'
import type { Locale } from '@/stores/ui-store'
import type { CheckoutMessages } from '../messages'

/**
 * Subtotal, shipping (free at zero), total, and cash on delivery, exactly as
 * the API sent them: no arithmetic here (FR-003, FR-009). `pieces`, when
 * given, is shown beside the subtotal.
 */
export function OrderSummary({
  totals,
  pieces,
  locale,
  t,
}: {
  totals: { subtotal: string; shippingFee: string; total: string }
  pieces?: number
  locale: Locale
  t: CheckoutMessages
}) {
  const free = Number(totals.shippingFee) === 0
  return (
    <dl className="grid gap-3 text-sm" data-testid="order-summary">
      <div className="flex items-center justify-between gap-4">
        <dt className="flex items-center gap-1.5 text-muted-foreground">
          <span>{t.subtotal}</span>
          {pieces !== undefined ? (
            <span className="text-xs whitespace-nowrap">({t.itemsCount(formatNumber(pieces, locale))})</span>
          ) : null}
        </dt>
        <dd className="font-medium tabular-nums">{formatMoney(totals.subtotal, locale)}</dd>
      </div>
      <div className="flex items-center justify-between gap-4">
        <dt className="flex items-center gap-1.5 text-muted-foreground">
          <TruckIcon className="size-4" aria-hidden />
          <span>{t.shipping}</span>
        </dt>
        <dd className="tabular-nums">
          {free ? (
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              {t.freeShipping}
            </span>
          ) : (
            <span className="font-medium">{formatMoney(totals.shippingFee, locale)}</span>
          )}
        </dd>
      </div>
      <div className="mt-1 flex items-center justify-between gap-4 rounded-xl border border-dashed border-primary/30 bg-primary/5 px-4 py-3">
        <dt className="grid">
          <span className="text-base font-semibold">{t.total}</span>
          <span className="text-xs text-muted-foreground">{t.includesShipping}</span>
        </dt>
        <dd className="text-xl font-bold text-primary-text tabular-nums" data-testid="total">
          {formatMoney(totals.total, locale)}
        </dd>
      </div>
      <div className="flex items-center justify-between gap-4">
        <dt className="text-muted-foreground">{t.paymentMethod}</dt>
        <dd>
          <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs font-medium">
            <BanknoteIcon className="size-3.5 text-primary-text" aria-hidden />
            {t.cashOnDelivery}
          </span>
        </dd>
      </div>
    </dl>
  )
}
