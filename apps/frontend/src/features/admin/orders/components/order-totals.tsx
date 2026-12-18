import type { ManualOrderQuote } from '@orderflow/shared';
import { Loader2Icon } from 'lucide-react';
import { formatMoney } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { orderMessages } from '../messages';

/** The totals exactly as the store's quote states them (FR-017). */
export function OrderTotals({
  quote,
  loading,
}: {
  quote: ManualOrderQuote | undefined;
  loading: boolean;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale);
  const money = (amount: string) => formatMoney(amount, locale);
  return (
    <section
      aria-label={t.form.totals}
      className="grid gap-2 rounded-lg bg-muted/40 p-4 text-sm"
    >
      <h3 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {t.form.totals}
        {loading ? (
          <Loader2Icon className="size-3 animate-spin" aria-hidden />
        ) : null}
      </h3>
      {quote ? (
        <dl className="grid gap-1.5">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{t.detail.subtotal}</dt>
            <dd>{money(quote.subtotal)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{t.detail.shippingFee}</dt>
            <dd>
              {Number(quote.shippingFee) === 0
                ? t.detail.free
                : money(quote.shippingFee)}
            </dd>
          </div>
          <div className="flex justify-between gap-4 border-t pt-1.5 font-semibold">
            <dt>{t.detail.total}</dt>
            <dd>{money(quote.total)}</dd>
          </div>
        </dl>
      ) : (
        <p className="text-muted-foreground">{t.common.none}</p>
      )}
    </section>
  );
}
