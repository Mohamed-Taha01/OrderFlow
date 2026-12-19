import type { ReadyOrderRow } from '@orderflow/shared';
import { Loader2Icon, PackageOpenIcon, PlayIcon } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { PageError, PageLoading } from '@/components/page-state';
import { Pager } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { errorCode } from '@/lib/error-messages';
import { formatDateTime, formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useReadyList, useStartPreparation } from './api';
import { fulfillmentCodeMessage, fulfillmentMessages } from './messages';

/**
 * US1: the ready list (FR-001–FR-003). The store's `Ready` orders, the
 * longest waiting first, 25 to a page. Starting one opens its preparation.
 */
export function ReadyListPage({ canStart }: { canStart: boolean }) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const [params, setParams] = useSearchParams();
  const requested = Number(params.get('page'));
  const page = Number.isInteger(requested) && requested > 1 ? requested : 1;
  const ready = useReadyList(page);

  return (
    <div className="grid gap-6 *:min-w-0">
      <PageHeader
        title={t.ready.title}
        description={t.ready.intro}
        meta={
          ready.data ? (
            <span className="text-sm text-muted-foreground">{t.ready.count(ready.data.total)}</span>
          ) : null
        }
      />

      {ready.isPending ? (
        <PageLoading />
      ) : ready.isError ? (
        <PageError onRetry={() => void ready.refetch()} />
      ) : ready.data.items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span
              className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary"
              aria-hidden
            >
              <PackageOpenIcon className="size-6" />
            </span>
            <p className="text-sm text-muted-foreground">{t.ready.empty}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="relative overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs tracking-wide text-muted-foreground">
                <tr>
                  {Object.values(t.ready.columns).map((label) => (
                    <th key={label} className="px-4 py-2.5 text-start font-medium whitespace-nowrap">
                      {label}
                    </th>
                  ))}
                  <th className="px-4 py-2.5">
                    <span className="sr-only">{t.ready.start}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {ready.data.items.map((order) => (
                  <ReadyRow key={order.id} order={order} canStart={canStart} />
                ))}
              </tbody>
            </table>
          </div>
          <Pager
            page={ready.data.page}
            pages={Math.max(1, Math.ceil(ready.data.total / ready.data.pageSize))}
            onPage={(next) => setParams(next > 1 ? { page: String(next) } : {}, { replace: true })}
            labels={t.common}
          />
        </>
      )}
    </div>
  );
}

function ReadyRow({ order, canStart }: { order: ReadyOrderRow; canStart: boolean }) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const navigate = useNavigate();
  const start = useStartPreparation(order.id);
  const preparation = `/fulfillment/orders/${order.id}`;

  return (
    <tr className="border-t transition-colors hover:bg-muted/30">
      <td className="px-4 py-3 whitespace-nowrap">
        <Link to={preparation} className="font-medium hover:underline" dir="ltr">
          {order.orderNumber}
        </Link>
      </td>
      <td className="px-4 py-3">
        {order.customerName ?? <span className="text-muted-foreground">{t.ready.noName}</span>}
      </td>
      <td className="px-4 py-3">{formatNumber(order.activeLineCount, locale)}</td>
      <td className="px-4 py-3">{formatNumber(order.pieceCount, locale)}</td>
      <td className="px-4 py-3 whitespace-nowrap">{t.deposit[order.depositStatus]}</td>
      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{formatDateTime(order.readyAt, locale)}</td>
      <td className="px-4 py-3 text-end">
        {canStart ? (
          <div className="grid justify-items-end gap-1">
            <Button
              type="button"
              size="sm"
              disabled={start.isPending}
              onClick={() =>
                start.mutate(undefined, {
                  // The preparation page announces the start (PreparationNotice).
                  onSuccess: (result) => void navigate(preparation, { state: { outcome: result.outcome } }),
                })
              }
            >
              {start.isPending ? <Loader2Icon className="animate-spin" aria-hidden /> : <PlayIcon aria-hidden />}
              {start.isPending ? t.ready.starting : t.ready.start}
            </Button>
            {start.isError ? (
              <p role="alert" className="text-xs text-destructive">
                {fulfillmentCodeMessage(locale, errorCode(start.error))}
              </p>
            ) : null}
          </div>
        ) : null}
      </td>
    </tr>
  );
}
