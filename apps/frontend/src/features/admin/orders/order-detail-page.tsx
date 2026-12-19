import {
  governorateName,
  orderActions,
  type OrderActionResult,
  type OrderDetail,
  type PermissionKey,
  PREPARATION_PERMISSION_KEYS,
} from '@orderflow/shared';
import {
  BanknoteIcon,
  CircleCheckIcon,
  Loader2Icon,
  PhoneCallIcon,
  WalletIcon,
  XCircleIcon,
  CircleAlertIcon,
  HistoryIcon,
  ImageOffIcon,
  ListIcon,
  LockIcon,
  type LucideIcon,
  PackageOpenIcon,
  PencilIcon,
  TruckIcon,
  UserIcon,
} from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { PageError, PageLoading } from '@/components/page-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useOrder, useRetryReservation } from './api';
import { ActionError } from './components/action-error';
import { CancelLinePanel } from './components/cancel-line-panel';
import { CancelPanel } from './components/cancel-panel';
import { ContactAttemptPanel } from './components/contact-attempt-panel';
import { DepositPanel } from './components/deposit-panel';
import { LatestAttempt } from './components/latest-attempt';
import { CourierRecord } from '@/components/courier-record';
import { OrderBadge } from '@/components/order-badge';
import { OrderTimeline } from './components/order-timeline';
import { orderMessages } from './messages';

/** A titled block of the detail, named for screen readers by its heading. */
function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Card className="gap-0 py-0" role="region" aria-labelledby={id}>
      <CardHeader className="flex items-center gap-3 border-b px-5 py-4">
        <span
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
          aria-hidden
        >
          <Icon className="size-4" />
        </span>
        <CardTitle>
          <h2 id={id} className="text-base font-semibold">
            {title}
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-5 py-5">{children}</CardContent>
    </Card>
  );
}

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

/**
 * The quantity each line's variant needs over the order's open lines, when
 * the store has less available (research.md R10). Keyed by line id.
 */
function shortLines(order: OrderDetail): Map<string, number> {
  const wanted = new Map<string, number>();
  for (const line of order.lines)
    if (line.lineStatus === 'Open')
      wanted.set(
        line.variantId,
        (wanted.get(line.variantId) ?? 0) + line.quantity,
      );
  const short = new Map<string, number>();
  for (const line of order.lines)
    if (
      line.lineStatus === 'Open' &&
      line.available !== null &&
      line.available < (wanted.get(line.variantId) ?? 0)
    )
      short.set(line.id, line.available);
  return short;
}

/**
 * Specs 006 US2 and 007: one order as staff see it: customer, address, lines
 * with their snapshots, the money as the store computed it, shipments, and
 * the timeline. Week 7 adds the call, deposit, reservation, and cancellation
 * actions that `orderActions` offers for the member's permissions.
 */
export function OrderDetailPage({
  canEdit,
  permissions = [],
}: {
  canEdit: boolean;
  permissions?: readonly PermissionKey[];
}) {
  const { id = '' } = useParams();
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale);
  const order = useOrder(id);
  const retry = useRetryReservation(id);
  const [notice, setNotice] = useState<OrderActionResult | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);

  if (order.isPending) return <PageLoading />;
  if (order.isError) return <PageError onRetry={() => void order.refetch()} />;
  const data: OrderDetail = order.data;
  const actions = orderActions(
    {
      orderStatus: data.orderStatus,
      depositStatus: data.deposit.status,
      confirmed: data.contact.confirmed,
      hasDeliveredShipment: data.hasDeliveredShipment,
    },
    permissions,
  );
  const short = shortLines(data);
  const done = (result: OrderActionResult) => {
    retry.reset();
    setCancelling(null);
    setNotice(result);
  };
  const canCancelLine = permissions.includes('orders.cancel');
  const cancellingLine = data.lines.find((line) => line.id === cancelling && line.cancellable) ?? null;
  // The shipping page (specs/010): for a member holding either shipping key,
  // once the order is prepared or something has left.
  const shippable =
    (permissions.includes('shipping.handover') || permissions.includes('shipping.update')) &&
    (data.orderStatus === 'InFulfillment' || data.shipments.length > 0);
  const retryReservation = () => {
    setNotice(null);
    retry.mutate({ expectedUpdatedAt: data.updatedAt }, { onSuccess: done });
  };
  const lineLabel = (lineId: string) => {
    const line = data.lines.find((item) => item.id === lineId);
    if (!line) return t.common.none;
    const variant = [line.size, line.color].filter(Boolean).join(' / ');
    return variant ? `${line.productName} (${variant})` : line.productName;
  };
  const failedOutcome =
    notice?.outcome === 'shortage' || notice?.outcome === 'not_for_sale';
  const showConfirmation =
    data.orderStatus === 'AwaitingConfirmation' || data.contact.latest !== null;
  const money = (amount: string) => formatMoney(amount, locale);
  const none = <span className="text-muted-foreground">{t.common.none}</span>;
  // The preparation screen (specs/008 and 009): for a member holding any of
  // the keys it serves, while the order is prepared, and on a cancelled
  // order whose held line may still carry an open stock case.
  const preparable =
    PREPARATION_PERMISSION_KEYS.some((key) => permissions.includes(key)) &&
    (data.orderStatus === 'Ready' ||
      data.orderStatus === 'InFulfillment' ||
      (data.orderStatus === 'Cancelled' && data.timeline.some((entry) => entry.event === 'line_held')));
  const customer = data.customer;
  const governorate = customer.governorate
    ? (governorateName(customer.governorate, locale) ?? customer.governorate)
    : null;

  return (
    <div className="grid gap-6 *:min-w-0">
      <PageHeader
        back={{ to: '/orders', label: t.common.back }}
        title={<span dir="ltr">{data.orderNumber}</span>}
        meta={
          <>
            <OrderBadge badge={data.badge} />
            <span className="text-sm text-muted-foreground">
              {t.sources[data.source]}
            </span>
          </>
        }
        description={`${t.detail.createdAt} ${formatDateTime(data.createdAt, locale)}`}
        actions={
          <>
            {canEdit && data.editable ? (
              <Button asChild variant="outline">
                <Link to={`/orders/${data.id}/edit`}>
                  <PencilIcon aria-hidden />
                  {t.common.edit}
                </Link>
              </Button>
            ) : null}
            {preparable ? (
              <Button asChild variant="outline">
                <Link to={`/fulfillment/orders/${data.id}`}>
                  <PackageOpenIcon aria-hidden />
                  {t.detail.preparationLink}
                </Link>
              </Button>
            ) : null}
            {shippable ? (
              <Button asChild variant="outline">
                <Link to={`/shipments/orders/${data.id}`}>
                  <TruckIcon aria-hidden />
                  {t.detail.shippingLink}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {data.preparation ? (
        <p className="text-sm text-muted-foreground">
          {t.detail.preparer}{' '}
          <span dir="ltr" className="font-medium text-foreground">
            {data.preparation.by.email}
          </span>{' '}
          · {t.detail.preparerSince} {formatDateTime(data.preparation.since, locale)}
        </p>
      ) : null}

      {!data.editable ? (
        <Alert>
          <LockIcon aria-hidden />
          <AlertDescription>{t.detail.lockedNote}</AlertDescription>
        </Alert>
      ) : null}

      {data.missingFields.length > 0 ? (
        <section
          aria-label={t.detail.missing}
          className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4"
        >
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <CircleAlertIcon className="size-4 text-amber-600" aria-hidden />
            {t.detail.missing}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {data.missingFields.map((field) => (
              <li key={field}>
                <Badge variant="outline">{t.missing[field]}</Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {notice ? (
        <Alert
          role="status"
          variant={failedOutcome ? 'destructive' : 'default'}
        >
          {failedOutcome ? (
            <CircleAlertIcon aria-hidden />
          ) : (
            <CircleCheckIcon aria-hidden />
          )}
          <AlertDescription className="grid gap-1">
            <span>{t.outcomes[notice.outcome]}</span>
            {notice.lines.length > 0 ? (
              <ul aria-label={t.actions.shortLines} className="grid gap-0.5">
                {notice.lines.map((line) => (
                  <li key={line.orderItemId}>
                    {t.actions.shortLine(
                      lineLabel(line.orderItemId),
                      formatNumber(line.wanted, locale),
                      formatNumber(line.available, locale),
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-6 *:min-w-0">
          {showConfirmation ? (
            <Section icon={PhoneCallIcon} title={t.actions.confirmation}>
              <div className="grid gap-4">
                <LatestAttempt attempt={data.contact.latest} />
                {actions.has('retryReservation') ? (
                  <div className="grid gap-2">
                    {retry.isError ? (
                      <ActionError
                        error={retry.error}
                        onRetry={retryReservation}
                      />
                    ) : null}
                    <div>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={retry.isPending}
                        onClick={retryReservation}
                      >
                        {retry.isPending ? (
                          <Loader2Icon className="animate-spin" aria-hidden />
                        ) : null}
                        {retry.isPending ? t.actions.retrying : t.actions.retry}
                      </Button>
                    </div>
                  </div>
                ) : null}
                {actions.has('recordAttempt') ? (
                  <ContactAttemptPanel
                    key={data.id}
                    order={data}
                    canDeposit={permissions.includes('orders.deposit')}
                    onDone={done}
                  />
                ) : null}
              </div>
            </Section>
          ) : null}

          <Section icon={ListIcon} title={t.detail.lines}>
            <div className="-mx-5 -my-5 overflow-x-auto">
              <table className="w-full text-sm">
                <tbody>
                  {data.lines.map((line) => {
                    const variant = [line.size, line.color]
                      .filter(Boolean)
                      .join(' / ');
                    const removed = line.lineStatus === 'Cancelled';
                    return (
                      <tr
                        key={line.id}
                        className={
                          removed
                            ? 'border-b text-muted-foreground last:border-0'
                            : 'border-b last:border-0'
                        }
                      >
                        <td className="w-14 py-3 ps-5">
                          {line.imageUrl ? (
                            <img
                              src={line.imageUrl}
                              alt=""
                              className="size-10 rounded-md object-cover ring-1 ring-foreground/10"
                            />
                          ) : (
                            <span
                              className="flex size-10 items-center justify-center rounded-md bg-muted"
                              aria-hidden
                            >
                              <ImageOffIcon className="size-4 text-muted-foreground" />
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <div
                            className={
                              removed
                                ? 'font-medium line-through'
                                : 'font-medium'
                            }
                          >
                            {line.productName}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                            {variant ? <span>{variant}</span> : null}
                            <span dir="ltr">{line.sku}</span>
                            {line.lineStatus !== 'Open' ? (
                              <Badge variant="outline">
                                {t.lineStatuses[line.lineStatus]}
                              </Badge>
                            ) : null}
                            {!line.forSale && !removed ? (
                              <span>{t.detail.notForSale}</span>
                            ) : null}
                            {short.has(line.id) ? (
                              <Badge variant="destructive">
                                {t.actions.available(
                                  formatNumber(short.get(line.id) ?? 0, locale),
                                )}
                              </Badge>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div>
                            {formatNumber(line.quantity, locale)} ×{' '}
                            {money(line.unitPrice)}
                          </div>
                          {line.priceReason !== null ? (
                            <div className="grid text-xs text-muted-foreground">
                              <span>
                                {t.detail.catalogPrice(
                                  money(line.catalogUnitPrice),
                                )}
                              </span>
                              <span>
                                {t.detail.reason}: {line.priceReason}
                              </span>
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 pe-5 text-end font-medium whitespace-nowrap">
                          <div>{money(line.lineTotal)}</div>
                          {canCancelLine && line.cancellable ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="text-destructive"
                              aria-label={`${t.actions.cancelLine}: ${line.productName}`}
                              onClick={() => {
                                setNotice(null);
                                setCancelling(line.id);
                              }}
                            >
                              {t.actions.cancelLine}
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {cancellingLine ? (
              <div className="mt-8">
                <CancelLinePanel
                  key={cancellingLine.id}
                  order={data}
                  line={cancellingLine}
                  canDeposit={permissions.includes('orders.deposit')}
                  onDone={done}
                  onClose={() => setCancelling(null)}
                />
              </div>
            ) : null}
          </Section>

          <Section icon={HistoryIcon} title={t.detail.timeline}>
            <OrderTimeline entries={data.timeline} lines={data.lines} />
          </Section>
        </div>

        <div className="grid content-start gap-6 *:min-w-0">
          <Section icon={UserIcon} title={t.detail.customer}>
            <dl className="grid gap-2">
              <Row label={t.form.fullName}>
                {customer.fullName ?? (
                  <span className="text-muted-foreground">{t.list.noName}</span>
                )}
              </Row>
              <Row label={t.form.phone}>
                {customer.phone ? (
                  <span dir="ltr">{customer.phone}</span>
                ) : (
                  none
                )}
              </Row>
              <Row label={t.form.governorate}>{governorate ?? none}</Row>
              <Row label={t.form.area}>{customer.area ?? none}</Row>
              <Row label={t.form.street}>{customer.street ?? none}</Row>
              {customer.landmark ? (
                <Row label={t.detail.landmark}>{customer.landmark}</Row>
              ) : null}
              {data.notes ? (
                <Row label={t.detail.notes}>{data.notes}</Row>
              ) : null}
            </dl>
          </Section>

          <Section icon={BanknoteIcon} title={t.detail.money}>
            <dl className="grid gap-2">
              <Row label={t.detail.subtotal}>{money(data.subtotal)}</Row>
              <Row label={t.detail.shippingFee}>
                {Number(data.shippingFee) === 0
                  ? t.detail.free
                  : money(data.shippingFee)}
              </Row>
              <Row label={t.detail.total}>{money(data.total)}</Row>
              <Row label={t.detail.balanceDue}>{money(data.balanceDue)}</Row>
              <div className="my-1 border-t" />
              <Row label={t.detail.collection}>
                {t.collection[data.collection.status]}
              </Row>
            </dl>
          </Section>

          <Section icon={WalletIcon} title={t.actions.depositTitle}>
            <DepositPanel
              key={data.id}
              order={data}
              actions={actions}
              onDone={done}
            />
          </Section>

          {actions.has('cancel') ? (
            <Section icon={XCircleIcon} title={t.actions.cancelTitle}>
              <CancelPanel key={data.id} order={data} onDone={done} />
            </Section>
          ) : null}

          <Section icon={TruckIcon} title={t.detail.shipments}>
            {data.shipments.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t.detail.noShipments}
              </p>
            ) : (
              <div className="grid gap-3">
                {data.shipments.map((shipment) => (
                  <CourierRecord
                    key={shipment.id}
                    shipment={shipment}
                    status={t.shipping.statuses[shipment.status]}
                    text={t.shipping.record}
                    locale={locale}
                  />
                ))}
              </div>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
