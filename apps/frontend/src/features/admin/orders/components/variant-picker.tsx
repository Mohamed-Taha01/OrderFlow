import type { VariantPick } from '@orderflow/shared';
import { SearchIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { formatMoney, formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useVariantOptions } from '../api';
import { orderMessages } from '../messages';

/** Waits until typing pauses before searching, so each keystroke is not a request. */
function useDebounced(value: string, ms = 250): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * Finds a variant for sale by name or SKU (`GET /api/admin/variants?forSale=true`,
 * research.md R7), with the store's price and the exact number available.
 * Availability is shown, never enforced: nothing is reserved before confirmation.
 */
export function VariantPicker({
  onPick,
}: {
  onPick: (variant: VariantPick) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale);
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const results = useVariantOptions(q);
  const open = q.length > 0 && text.trim().length > 0;

  return (
    <div className="grid gap-2">
      <div className="relative">
        <SearchIcon
          className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          className="ps-9"
          aria-label={t.form.addLine}
          placeholder={t.form.searchVariant}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      {open && results.data ? (
        results.data.length ? (
          <ul
            className="grid max-h-72 gap-1 overflow-y-auto rounded-lg border p-1"
            aria-label={t.form.addLine}
          >
            {results.data.map((variant) => {
              const options = [variant.size, variant.color]
                .filter(Boolean)
                .join(' / ');
              return (
                <li key={variant.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-start text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                    onClick={() => {
                      onPick(variant);
                      setText('');
                    }}
                  >
                    <span className="grid gap-0.5">
                      <span>
                        {variant.productName}
                        {options ? ` · ${options}` : ''}
                      </span>
                      <span
                        className="font-mono text-xs text-muted-foreground"
                        dir="ltr"
                      >
                        {variant.sku}
                      </span>
                    </span>
                    <span className="grid justify-items-end gap-0.5 text-xs">
                      <span className="font-medium">
                        {formatMoney(variant.unitPrice, locale)}
                      </span>
                      <span className="text-muted-foreground">
                        {t.form.available(
                          formatNumber(variant.available, locale),
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t.form.noVariants}</p>
        )
      ) : null}
    </div>
  );
}
