import {
  lineActions,
  type PermissionKey,
  type PreparationLineView,
  type PreparationOutcome,
  preparationActions,
} from '@orderflow/shared';
import { CircleCheckIcon, TruckIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { OrderBadge } from '@/components/order-badge';
import { PageHeader } from '@/components/page-header';
import { PageError, PageLoading } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { formatDateTime, formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { usePreparation } from './api';
import { LineProgress } from './components/line-progress';
import { PickLineForm } from './components/pick-line-form';
import { PreparationHeader } from './components/preparation-header';
import { ResolveLinePanel } from './components/resolve-line-panel';
import { fulfillmentMessages } from './messages';

/**
 * US1–US4: one order's preparation. The header shows the preparer and offers
 * start or takeover; each line shows its status, its last pick, and its open
 * case, and the current preparer records a pick on each pickable line.
 */
export function PreparationPage({ me, permissions }: { me: string; permissions: readonly PermissionKey[] }) {
  const { id = '' } = useParams();
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const view = usePreparation(id);
  const location = useLocation();
  const navigate = useNavigate();
  // The last action's outcome, announced until the next one. A start from the
  // ready list arrives in the navigation state.
  const [notice, setNotice] = useState<PreparationOutcome | null>(
    () => (location.state as { outcome?: PreparationOutcome } | null)?.outcome ?? null,
  );
  // Drop that state once read, so a reload does not announce the start again.
  useEffect(() => {
    if (location.state) void navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);

  if (view.isPending) return <PageLoading />;
  if (view.isError) return <PageError onRetry={() => void view.refetch()} />;

  const order = view.data.order;
  const actions = preparationActions(
    { orderStatus: order.orderStatus, preparerId: order.preparation?.by.id ?? null },
    me,
    permissions,
  );
  const byLine = new Map<string, PreparationLineView>(view.data.lines.map((line) => [line.orderItemId, line]));
  const prepared = order.orderStatus === 'Ready' || order.orderStatus === 'InFulfillment';
  // specs/010-shipping-tracking: a packed open line can leave with the courier.
  const readyToShip =
    permissions.includes('shipping.handover') &&
    order.orderStatus === 'InFulfillment' &&
    order.lines.some((line) => line.lineStatus === 'Open' && line.packed);

  return (
    <div className="grid gap-6 *:min-w-0">
      <PageHeader
        back={{ to: '/fulfillment', label: t.preparation.back }}
        title={<span dir="ltr">{t.preparation.title(order.orderNumber)}</span>}
        meta={<OrderBadge badge={order.badge} />}
        actions={
          <>
            {readyToShip ? (
              <Button asChild>
                <Link to={`/shipments/orders/${order.id}`}>
                  <TruckIcon aria-hidden />
                  {t.preparation.shippingLink}
                </Link>
              </Button>
            ) : null}
            <Link to={`/orders/${order.id}`} className="text-sm text-muted-foreground hover:underline">
              {t.preparation.orderLink}
            </Link>
          </>
        }
      />

      {notice ? (
        <Alert role="status">
          <CircleCheckIcon aria-hidden />
          <AlertDescription>{t.outcomes[notice]}</AlertDescription>
        </Alert>
      ) : null}

      <PreparationHeader view={view.data} actions={actions} onOutcome={setNotice} />
      {!prepared ? <p className="text-sm text-muted-foreground">{t.preparation.closed}</p> : null}

      <section aria-labelledby="preparation-lines" className="grid gap-3">
        <h2 id="preparation-lines" className="text-lg font-semibold">
          {t.preparation.lines}
        </h2>
        <ul className="grid gap-3">
          {order.lines.map((line) => {
            const state = byLine.get(line.id);
            const latest = state?.latestPick ?? null;
            const found = state?.case ?? null;
            const otherActiveLines = order.lines.filter(
              (other) => other.id !== line.id && (other.lineStatus === 'Open' || other.lineStatus === 'Held'),
            ).length;
            const allowed = lineActions(
              {
                orderStatus: order.orderStatus,
                preparerId: order.preparation?.by.id ?? null,
                depositStatus: order.deposit.status,
              },
              {
                lineStatus: line.lineStatus,
                picked: state?.picked ?? false,
                reviewed: line.reviewed,
                packed: line.packed,
                caseStatus: found?.status ?? null,
                otherActiveLines,
              },
              me,
              permissions,
              view.data.reviewerMustDiffer,
            );
            const canPick = allowed.has('pick');
            return (
              <li key={line.id} className="grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="grid gap-1">
                    <p className="font-medium">{line.productName}</p>
                    <p className="text-sm text-muted-foreground">
                      <span dir="ltr">{line.sku}</span>
                      {[line.size, line.color].filter(Boolean).length > 0
                        ? ` · ${[line.size, line.color].filter(Boolean).join(' · ')}`
                        : null}
                    </p>
                  </div>
                  <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                    <div className="flex gap-2">
                      <dt className="text-muted-foreground">{t.preparation.quantity}</dt>
                      <dd>{formatNumber(line.quantity, locale)}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="text-muted-foreground">{t.preparation.lineStatus}</dt>
                      <dd className={line.lineStatus === 'Held' ? 'font-medium text-destructive' : undefined}>
                        {t.lineStatuses[line.lineStatus]}
                      </dd>
                    </div>
                  </dl>
                </div>

                {latest ? (
                  <p className="text-sm">
                    <span className="text-muted-foreground">{t.preparation.lastPick}: </span>
                    {t.picking[latest.status]} ·{' '}
                    {t.preparation.pickedOf(
                      formatNumber(latest.pickedQuantity, locale),
                      formatNumber(latest.expectedQuantity, locale),
                    )}{' '}
                    · <span dir="ltr">{t.preparation.by(latest.by.email)}</span> ·{' '}
                    {formatDateTime(latest.at, locale)}
                  </p>
                ) : null}

                {found ? (
                  <ResolveLinePanel
                    orderId={order.id}
                    lineId={line.id}
                    found={found}
                    stock={state?.stock ?? null}
                    allowed={allowed}
                    lastLine={otherActiveLines === 0}
                    depositReceived={order.deposit.status === 'Received'}
                    cancelledOrder={order.orderStatus === 'Cancelled'}
                    held={line.lineStatus === 'Held'}
                    onOutcome={setNotice}
                  />
                ) : null}

                {(order.orderStatus === 'InFulfillment' && line.lineStatus === 'Open') || state?.review || state?.packing ? (
                  <LineProgress
                    orderId={order.id}
                    lineId={line.id}
                    review={state?.review ?? null}
                    packing={state?.packing ?? null}
                    canReview={allowed.has('review')}
                    canPack={allowed.has('pack')}
                    differentReviewer={view.data.reviewerMustDiffer && order.preparation?.by.id === me}
                    onOutcome={setNotice}
                  />
                ) : null}

                {canPick ? <PickLineForm orderId={order.id} line={line} onOutcome={setNotice} /> : null}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
