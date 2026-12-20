import {
  ORDER_QUEUES,
  ORDER_SOURCES,
  ORDER_STATUSES,
  type OrderQueue,
  type OrderSource,
  type OrderStatus,
} from '@orderflow/shared';
import { ClipboardListIcon, LayoutDashboardIcon, PlusIcon, XIcon } from 'lucide-react';
import { useDeferredValue } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { PageError, PageLoading } from '@/components/page-state';
import { Pager } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import {
  isFiltered,
  listQuery,
  useOrders,
  type OrderFilters as Filters,
} from './api';
import { OrderBadge } from '@/components/order-badge';
import { orderQueueLabel } from '@/components/order-queue';
import { OrderFilters } from './components/order-filters';
import { orderMessages } from './messages';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The filters as the address holds them; unknown values are dropped. */
function readFilters(params: URLSearchParams): Filters {
  const page = Number(params.get('page'));
  const date = (key: string) => {
    const value = params.get(key) ?? '';
    return DATE.test(value) ? value : '';
  };
  return {
    q: params.get('q') ?? '',
    status: params
      .getAll('status')
      .filter((v): v is OrderStatus =>
        (ORDER_STATUSES as readonly string[]).includes(v),
      ),
    source: params
      .getAll('source')
      .filter((v): v is OrderSource =>
        (ORDER_SOURCES as readonly string[]).includes(v),
      ),
    from: date('from'),
    to: date('to'),
    queue: (ORDER_QUEUES as readonly string[]).includes(params.get('queue') ?? '')
      ? (params.get('queue') as OrderQueue)
      : null,
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/**
 * US1: the order register (FR-001–FR-005). Storefront and manual orders,
 * newest first, 25 to a page, with the employee badge. Search and filters
 * live in the address.
 */
export function OrdersPage({ canCreate }: { canCreate: boolean }) {
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale);
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const q = useDeferredValue(filters.q);
  const orders = useOrders({ ...filters, q });

  const change = (next: Filters) =>
    setParams(new URLSearchParams(listQuery(next)), { replace: true });

  return (
    <div className="grid gap-6 *:min-w-0">
      <PageHeader
        title={t.list.title}
        meta={
          orders.data ? (
            <span className="text-sm text-muted-foreground">
              {t.list.count(orders.data.total)}
            </span>
          ) : null
        }
        actions={
          canCreate ? (
            <Button asChild>
              <Link to="/orders/new">
                <PlusIcon aria-hidden />
                {t.list.newOrder}
              </Link>
            </Button>
          ) : null
        }
      />

      {filters.queue ? (
        <div
          role="status"
          aria-label={t.list.fromDashboard}
          className="flex w-fit items-center gap-2 rounded-full border bg-accent px-3 py-1 text-sm"
        >
          <LayoutDashboardIcon className="size-4 text-muted-foreground" aria-hidden />
          {orderQueueLabel(locale, filters.queue)}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label={t.list.removeQueue(orderQueueLabel(locale, filters.queue))}
            onClick={() => change({ ...filters, queue: null, page: 1 })}
          >
            <XIcon aria-hidden />
          </Button>
        </div>
      ) : null}

      <OrderFilters value={filters} onChange={change} />

      {orders.isPending ? (
        <PageLoading />
      ) : orders.isError ? (
        <PageError onRetry={() => void orders.refetch()} />
      ) : orders.data.items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span
              className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary"
              aria-hidden
            >
              <ClipboardListIcon className="size-6" />
            </span>
            <p className="text-sm text-muted-foreground">
              {isFiltered(filters) ? t.list.noMatch : t.list.empty}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="relative overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs tracking-wide text-muted-foreground">
                <tr>
                  {Object.values(t.list.columns).map((label) => (
                    <th
                      key={label}
                      className="px-4 py-2.5 text-start font-medium whitespace-nowrap"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {orders.data.items.map((order) => (
                  <tr
                    key={order.id}
                    className="border-t transition-colors hover:bg-muted/30"
                  >
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Link
                        to={`/orders/${order.id}`}
                        className="font-medium hover:underline"
                        dir="ltr"
                      >
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                      {formatDateTime(order.createdAt, locale)}
                    </td>
                    <td className="px-4 py-3">
                      {order.customerName ?? (
                        <span className="text-muted-foreground">
                          {t.list.noName}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {order.customerPhone ? (
                        <span dir="ltr">{order.customerPhone}</span>
                      ) : (
                        <span className="text-muted-foreground">
                          {t.common.none}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">{t.sources[order.source]}</td>
                    <td className="px-4 py-3">
                      {formatNumber(order.activeLineCount, locale)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatMoney(order.total, locale)}
                    </td>
                    <td className="px-4 py-3">
                      <OrderBadge badge={order.badge} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager
            page={orders.data.page}
            pages={Math.max(
              1,
              Math.ceil(orders.data.total / orders.data.pageSize),
            )}
            onPage={(page) => change({ ...filters, page })}
            labels={t.common}
          />
        </>
      )}
    </div>
  );
}
