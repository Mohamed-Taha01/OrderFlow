import { PackageCheckIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { PageError, PageLoading } from '@/components/page-state';
import { Pager } from '@/components/pager';
import { Card, CardContent } from '@/components/ui/card';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui-store';
import { useLowStock } from './api';
import { productMessages } from './messages';

/**
 * specs/011-daily-dashboard research.md R3: the variants behind the
 * dashboard's low-stock counter, lowest available first. The API decides
 * which variants are low and every quantity; the page only shows them.
 */
export function LowStockPage() {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const copy = t.lowStock;
  const [page, setPage] = useState(1);
  const low = useLowStock(page);
  const n = (value: number) => formatNumber(value, locale);
  const pair = (size: string | null, color: string | null) =>
    [size, color].filter(Boolean).join(' / ') || t.common.none;

  return (
    <div className="grid gap-6 *:min-w-0">
      <PageHeader back={{ to: '/', label: copy.back }} title={copy.title} description={copy.subtitle} />

      {low.isPending ? (
        <PageLoading />
      ) : low.isError ? (
        <PageError onRetry={() => void low.refetch()} />
      ) : low.data.items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span
              className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary"
              aria-hidden
            >
              <PackageCheckIcon className="size-6" />
            </span>
            <p className="text-sm text-muted-foreground">{copy.empty}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Phones: one card per variant. */}
          <ul className="grid gap-3 md:hidden">
            {low.data.items.map((row) => (
              <li key={row.variantId}>
                <Card>
                  <CardContent className="grid gap-2">
                    <Link to={`/products/${row.productId}`} className="font-medium hover:underline">
                      {row.productName}
                    </Link>
                    <p className="text-sm text-muted-foreground">
                      <bdi dir="ltr">{row.sku}</bdi> · {pair(row.size, row.color)}
                    </p>
                    <dl className="grid grid-cols-3 gap-2 text-sm">
                      <Quantity label={copy.physical} value={n(row.physical)} />
                      <Quantity label={copy.reserved} value={n(row.reserved)} />
                      <Quantity label={copy.available} value={n(row.available)} strong={row.available === 0} />
                    </dl>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>

          {/* Desktop: a table. */}
          <div className="relative hidden overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10 md:block">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 text-start font-medium">{copy.product}</th>
                  <th className="px-4 py-2.5 text-start font-medium">{copy.sku}</th>
                  <th className="px-4 py-2.5 text-start font-medium">{copy.variant}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{copy.physical}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{copy.reserved}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{copy.available}</th>
                </tr>
              </thead>
              <tbody>
                {low.data.items.map((row) => (
                  <tr key={row.variantId} className="border-t transition-colors hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <Link to={`/products/${row.productId}`} className="font-medium hover:underline">
                        {row.productName}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <bdi dir="ltr">{row.sku}</bdi>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{pair(row.size, row.color)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{n(row.physical)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{n(row.reserved)}</td>
                    <td
                      className={cn(
                        'px-4 py-3 text-end font-semibold tabular-nums',
                        row.available === 0 && 'text-destructive',
                      )}
                    >
                      {n(row.available)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager
            page={low.data.page}
            pages={Math.max(1, Math.ceil(low.data.total / low.data.pageSize))}
            onPage={setPage}
            labels={t.common}
          />
        </>
      )}
    </div>
  );
}

function Quantity({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('tabular-nums', strong && 'font-semibold text-destructive')}>{value}</dd>
    </div>
  );
}
