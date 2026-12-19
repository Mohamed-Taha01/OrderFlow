import type { InProgressOrderRow } from '@orderflow/shared';
import { PackageOpenIcon } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { OrderBadge } from '@/components/order-badge';
import { PageHeader } from '@/components/page-header';
import { PageError, PageLoading } from '@/components/page-state';
import { Pager } from '@/components/pager';
import { Card, CardContent } from '@/components/ui/card';
import { formatDateTime, formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useInProgressList } from './api';
import { fulfillmentMessages } from './messages';

/**
 * specs/009-fulfillment-close FR-032: the orders in preparation, and the
 * cancelled ones whose stock case is still open, the longest in preparation
 * first. Each row says how many lines wait to be picked, reviewed, packed,
 * or resolved, so a reviewer, a packer, or a resolver finds their work.
 */
export function InProgressPage() {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const [params, setParams] = useSearchParams();
  const requested = Number(params.get('page'));
  const page = Number.isInteger(requested) && requested > 1 ? requested : 1;
  const list = useInProgressList(page);

  return (
    <div className="grid gap-6 *:min-w-0">
      <PageHeader
        title={t.inProgress.title}
        description={t.inProgress.intro}
        meta={
          list.data ? <span className="text-sm text-muted-foreground">{t.ready.count(list.data.total)}</span> : null
        }
      />

      {list.isPending ? (
        <PageLoading />
      ) : list.isError ? (
        <PageError onRetry={() => void list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span
              className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary"
              aria-hidden
            >
              <PackageOpenIcon className="size-6" />
            </span>
            <p className="text-sm text-muted-foreground">{t.inProgress.empty}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="relative overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs tracking-wide text-muted-foreground">
                <tr>
                  {Object.values(t.inProgress.columns).map((label) => (
                    <th key={label} className="px-4 py-2.5 text-start font-medium whitespace-nowrap">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((order) => (
                  <InProgressRow key={order.id} order={order} />
                ))}
              </tbody>
            </table>
          </div>
          <Pager
            page={list.data.page}
            pages={Math.max(1, Math.ceil(list.data.total / list.data.pageSize))}
            onPage={(next) => setParams(next > 1 ? { page: String(next) } : {}, { replace: true })}
            labels={t.common}
          />
        </>
      )}
    </div>
  );
}

function InProgressRow({ order }: { order: InProgressOrderRow }) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const steps = (
    [
      [order.openCases, t.inProgress.steps.openCases],
      [order.toPick, t.inProgress.steps.toPick],
      [order.toReview, t.inProgress.steps.toReview],
      [order.toPack, t.inProgress.steps.toPack],
      [order.toShip, t.inProgress.steps.toShip],
    ] as const
  ).filter(([count]) => count > 0);

  return (
    <tr className="border-t transition-colors hover:bg-muted/30">
      <td className="px-4 py-3 whitespace-nowrap">
        <Link to={`/fulfillment/orders/${order.id}`} className="font-medium hover:underline" dir="ltr">
          {order.orderNumber}
        </Link>
      </td>
      <td className="px-4 py-3">
        {order.customerName ?? <span className="text-muted-foreground">{t.ready.noName}</span>}
      </td>
      <td className="px-4 py-3">
        <OrderBadge badge={order.badge} />
      </td>
      <td className="px-4 py-3 whitespace-nowrap">
        {order.preparer ? <span dir="ltr">{order.preparer.email}</span> : null}
      </td>
      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
        {order.since ? formatDateTime(order.since, locale) : null}
      </td>
      <td className="px-4 py-3">
        {steps.length === 0 ? (
          <span className="text-muted-foreground">{t.inProgress.nothing}</span>
        ) : (
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {steps.map(([count, label]) => (
              <li key={label('')} className={label === t.inProgress.steps.openCases ? 'text-destructive' : undefined}>
                {label(formatNumber(count, locale))}
              </li>
            ))}
          </ul>
        )}
      </td>
    </tr>
  );
}
