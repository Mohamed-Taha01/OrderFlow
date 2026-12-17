import type { VariantPick } from '@orderflow/shared';
import { SearchIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useVariantSearch } from '../api';
import { productMessages } from '../messages';
import { rowLabel } from '../variant-options';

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
 * US3: finds a variant by SKU or product name (`GET /api/admin/variants?q`)
 * and hands the chosen one to `onPick`, with what is on the shelf now.
 */
export function VariantPicker({
  onPick,
}: {
  onPick: (variant: VariantPick) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const results = useVariantSearch(q);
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
          aria-label={t.receipt.pick}
          placeholder={t.receipt.pick}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      {open && results.data ? (
        results.data.length ? (
          <ul
            className="grid max-h-72 gap-1 overflow-y-auto rounded-lg border p-1"
            aria-label={t.receipt.pick}
          >
            {results.data.map((variant) => {
              const options = rowLabel(variant);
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
                      <span className="font-mono" dir="ltr">
                        {variant.sku}
                      </span>
                      <span className="text-muted-foreground">
                        {variant.productName}
                        {options ? ` · ${options}` : ''}
                        {variant.status === 'Archived'
                          ? ` · ${t.common.archived}`
                          : ''}
                      </span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t.receipt.onShelf(
                        formatNumber(variant.physical, locale),
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t.receipt.noResults}</p>
        )
      ) : null}
    </div>
  );
}
