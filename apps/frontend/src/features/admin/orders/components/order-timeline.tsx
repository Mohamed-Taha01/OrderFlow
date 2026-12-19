import type {
  ContactResult,
  DepositDisposition,
  DiscrepancyResolution,
  OrderLineView,
  OrderStatus,
  TimelineEntry,
} from '@orderflow/shared';
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { orderMessages } from '../messages';

/**
 * The order's history as the API maps it (research.md R10): who changed
 * which part and when. Names, phones, and addresses are never in it.
 */
export function OrderTimeline({
  entries,
  lines,
}: {
  entries: TimelineEntry[];
  lines: OrderLineView[];
}) {
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale);
  const status = (value: string | null) =>
    value ? (t.statuses[value as OrderStatus] ?? value) : t.common.none;
  const lineName = (id: string | null) => {
    const line = lines.find((item) => item.id === id);
    if (!line) return t.common.none;
    const variant = [line.size, line.color].filter(Boolean).join(' / ');
    return variant ? `${line.productName} (${variant})` : line.productName;
  };
  const quantity = (value: string | null) =>
    value === null ? t.common.none : formatNumber(Number(value), locale);
  const signed = (value: string | null) => {
    if (value === null) return t.common.none;
    const number = Number(value);
    return `${number > 0 ? '+' : ''}${formatNumber(number, locale)}`;
  };
  const price = (value: string | null) =>
    value === null ? t.common.none : formatMoney(value, locale);

  const text = (entry: TimelineEntry): string => {
    const tl = t.timeline;
    switch (entry.event) {
      case 'created':
        return tl.created(status(entry.to));
      case 'status_changed':
        return entry.lineId
          ? `${lineName(entry.lineId)}: ${tl.status_changed(entry.from ?? t.common.none, entry.to ?? t.common.none)}`
          : tl.status_changed(status(entry.from), status(entry.to));
      case 'customer_edited':
        return tl.customer_edited;
      case 'address_edited':
        return tl.address_edited;
      case 'notes_edited':
        return tl.notes_edited;
      case 'line_added':
        return tl.line_added(lineName(entry.lineId));
      case 'line_removed':
        return tl.line_removed(lineName(entry.lineId));
      case 'line_quantity_changed':
        return tl.line_quantity_changed(
          lineName(entry.lineId),
          quantity(entry.from),
          quantity(entry.to),
        );
      case 'line_price_changed':
        return tl.line_price_changed(
          lineName(entry.lineId),
          price(entry.from),
          price(entry.to),
        );
      case 'contact_attempt':
        return tl.contact_attempt(
          t.results[entry.to as ContactResult] ?? entry.to ?? t.common.none,
        );
      case 'reserved':
        return tl.reserved(lineName(entry.lineId));
      case 'released':
        return tl.released(lineName(entry.lineId));
      case 'reservation_refused':
        return tl.reservation_refused(
          lineName(entry.lineId),
          quantity(entry.from),
          quantity(entry.reason),
        );
      case 'deposit_requested':
        return tl.deposit_requested(price(entry.reason));
      case 'deposit_corrected':
        return tl.deposit_corrected(price(entry.reason));
      case 'deposit_withdrawn':
        return tl.deposit_withdrawn;
      case 'deposit_received':
        return tl.deposit_received(price(entry.reason));
      case 'deposit_disposition':
        return tl.deposit_disposition(
          t.dispositions[entry.to as DepositDisposition] ??
            entry.to ??
            t.common.none,
        );
      // specs/008-ready-list-picking research.md R8, R12: from and to are
      // the preparers' emails; a pick's from is the expected quantity and its
      // reason the picked one.
      case 'preparation_taken_over':
        return tl.preparation_taken_over(entry.from ?? t.common.none, entry.to ?? t.common.none);
      case 'line_picked':
        return tl.line_picked(lineName(entry.lineId), quantity(entry.reason), quantity(entry.from));
      case 'line_short':
        return tl.line_short(lineName(entry.lineId), quantity(entry.reason), quantity(entry.from));
      case 'line_held':
        return tl.line_held(lineName(entry.lineId));
      // specs/009-fulfillment-close research.md R9, R11: a resolution's to
      // is its value; an adjustment's to is the signed quantity.
      case 'line_reviewed':
        return tl.line_reviewed(lineName(entry.lineId));
      case 'line_packed':
        return tl.line_packed(lineName(entry.lineId));
      case 'discrepancy_resolved':
        return tl.discrepancy_resolved(
          lineName(entry.lineId),
          t.resolutions[entry.to as DiscrepancyResolution] ?? entry.to ?? t.common.none,
        );
      case 'stock_adjusted':
        return tl.stock_adjusted(lineName(entry.lineId), signed(entry.to));
      // specs/010-shipping-tracking research.md R15: shipment events carry no
      // line; a shipped line names its own.
      case 'handed_over':
        return tl.handed_over;
      case 'line_shipped':
        return tl.line_shipped(lineName(entry.lineId));
      case 'shipment_delivered':
        return tl.shipment_delivered;
      case 'shipment_failed':
        return tl.shipment_failed;
      case 'cancellation_requested':
        return tl.cancellation_requested;
    }
  };

  /** The free text shown under an event: a price reason, a call note, a cancellation reason. */
  const note = (entry: TimelineEntry): string | null => {
    if (!entry.reason) return null;
    switch (entry.event) {
      case 'line_price_changed':
      case 'contact_attempt':
      case 'deposit_disposition':
        return entry.reason;
      case 'status_changed':
        return entry.lineId
          ? null
          : ((t.codes as Record<string, string>)[entry.reason] ?? entry.reason);
      default:
        return null;
    }
  };

  return (
    <ol className="grid gap-4 border-s ps-5">
      {entries.map((entry, index) => (
        <li key={index} className="relative grid gap-0.5">
          <span
            className="absolute -start-[1.6rem] top-1.5 size-2.5 rounded-full bg-primary ring-4 ring-card"
            aria-hidden
          />
          <span className="text-sm font-medium">{text(entry)}</span>
          {note(entry) !== null ? (
            <span className="text-sm text-muted-foreground">
              {entry.event === 'contact_attempt'
                ? t.actions.note
                : t.detail.reason}
              : {note(entry)}
            </span>
          ) : null}
          <span className="text-xs text-muted-foreground">
            {entry.actor.kind === 'member' ? (
              <span dir="ltr">{entry.actor.email}</span>
            ) : (
              t.timeline.byCustomer
            )}
            {' · '}
            {formatDateTime(entry.at, locale)}
          </span>
        </li>
      ))}
    </ol>
  );
}
