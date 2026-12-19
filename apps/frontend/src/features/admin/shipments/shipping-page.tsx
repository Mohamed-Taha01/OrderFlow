import {
  type PermissionKey,
  shipmentStatusActions,
  type ShipmentStatusUpdate,
  type ShipmentView,
  type ShippingView,
} from '@orderflow/shared';
import { CircleAlertIcon, CircleCheckIcon, Loader2Icon, PackageIcon, PrinterIcon, TruckIcon } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { CourierRecord } from '@/components/courier-record';
import { OrderBadge } from '@/components/order-badge';
import { PageHeader } from '@/components/page-header';
import { PageError, PageLoading } from '@/components/page-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { errorCode } from '@/lib/error-messages';
import { formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useShipmentStatus, useShipping } from './api';
import { HandOverForm } from './components/hand-over-form';
import { shippingCodeMessage, shippingMessages } from './messages';

/**
 * The shipping page (specs/010-shipping-tracking research.md R14): the lines
 * ready to leave with the handover form, the lines staying behind, and each
 * shipment's courier record with "Delivered" and "Failed". Opens with either
 * shipping key; each action needs its own, and the API checks it anyway.
 */
export function ShippingPage({ permissions }: { permissions: readonly PermissionKey[] }) {
  const { id = '' } = useParams();
  const locale = useUiStore((state) => state.locale);
  const t = shippingMessages(locale);
  const shipping = useShipping(id);
  const [notice, setNotice] = useState<string | null>(null);

  if (shipping.isPending) return <PageLoading />;
  if (shipping.isError) return <PageError onRetry={() => void shipping.refetch()} />;
  const view: ShippingView = shipping.data;
  const canHandOver = permissions.includes('shipping.handover');
  const canUpdate = permissions.includes('shipping.update');
  const behind = view.lines.filter((line) => line.lineStatus !== 'Shipped' && !line.shippable);

  return (
    <div className="grid gap-6 *:min-w-0">
      <PageHeader
        back={{ to: `/orders/${view.orderId}`, label: t.back }}
        title={<span dir="ltr">{view.orderNumber}</span>}
        meta={<OrderBadge badge={view.badge} />}
        description={t.title(view.orderNumber)}
        actions={
          view.shipments.length > 0 ? (
            <Button type="button" variant="outline" className="print:hidden" onClick={() => window.print()}>
              <PrinterIcon aria-hidden />
              {t.print}
            </Button>
          ) : null
        }
      />

      {notice ? (
        <Alert role="status" className="print:hidden">
          <CircleCheckIcon aria-hidden />
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      {canHandOver && view.orderStatus === 'InFulfillment' ? (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TruckIcon className="size-4" aria-hidden />
              {t.handOver}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <HandOverForm
              key={view.updatedAt}
              view={view}
              onDone={() => setNotice(t.handedOver)}
            />
          </CardContent>
        </Card>
      ) : null}

      {behind.length > 0 ? (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PackageIcon className="size-4" aria-hidden />
              {t.behind}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-1.5 text-sm" aria-label={t.behind}>
              {behind.map((line) => {
                const variant = [line.size, line.color].filter(Boolean).join(' / ');
                const step =
                  line.lineStatus === 'Open' ? (!line.reviewed ? t.notReviewed : !line.packed ? t.notPacked : null) : null;
                return (
                  <li key={line.orderItemId} className="flex flex-wrap items-center gap-x-2">
                    <span className="font-medium">{line.productName}</span>
                    {variant ? <span className="text-muted-foreground">{variant}</span> : null}
                    <span>× {formatNumber(line.quantity, locale)}</span>
                    <Badge variant="outline">{t.lineStatuses[line.lineStatus]}</Badge>
                    {step ? <span className="text-xs text-muted-foreground">{step}</span> : null}
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-3" aria-labelledby="shipments-heading">
        <h2 id="shipments-heading" className="text-lg font-semibold">
          {t.shipments}
        </h2>
        {view.shipments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.noShipments}</p>
        ) : (
          view.shipments.map((shipment) => (
            <CourierRecord
              key={shipment.id}
              shipment={shipment}
              status={t.statuses[shipment.status]}
              text={t.record}
              locale={locale}
              actions={
                canUpdate ? (
                  <StatusActions orderId={view.orderId} shipment={shipment} onDone={(text) => setNotice(text)} />
                ) : null
              }
            />
          ))
        )}
      </section>
    </div>
  );
}

/** "Delivered" and "Failed" as §6.3 allows them, each after a confirmation step. */
function StatusActions({
  orderId,
  shipment,
  onDone,
}: {
  orderId: string;
  shipment: ShipmentView;
  onDone: (text: string) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = shippingMessages(locale);
  const update = useShipmentStatus(orderId);
  const [asking, setAsking] = useState<ShipmentStatusUpdate | null>(null);
  const moves = shipmentStatusActions(shipment.status);
  if (moves.length === 0) return null;

  if (asking) {
    return (
      <div className="grid gap-2">
        <p className="text-sm">{t.confirmStatus[asking]}</p>
        {update.isError ? (
          <Alert variant="destructive" role="alert">
            <CircleAlertIcon aria-hidden />
            <AlertDescription>
              {errorCode(update.error) === 'order_stale' ? t.stale : shippingCodeMessage(locale, errorCode(update.error))}
            </AlertDescription>
          </Alert>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={asking === 'Failed' ? 'destructive' : 'default'}
            disabled={update.isPending}
            onClick={() =>
              update.mutate(
                { shipmentId: shipment.id, status: asking },
                {
                  onSuccess: (result) => {
                    setAsking(null);
                    onDone(t.statusDone[result.outcome === 'failed' ? 'failed' : 'delivered']);
                  },
                },
              )
            }
          >
            {update.isPending ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            {t.confirm}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={update.isPending}
            onClick={() => {
              update.reset();
              setAsking(null);
            }}
          >
            {t.close}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      {moves.map((status) => (
        <Button
          key={status}
          type="button"
          variant={status === 'Failed' ? 'outline' : 'default'}
          onClick={() => setAsking(status)}
        >
          {t.setStatus[status]}
        </Button>
      ))}
    </>
  );
}
