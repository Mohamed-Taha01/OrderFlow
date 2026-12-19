import { governorateName, type ShipmentView } from '@orderflow/shared';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { formatDateTime, formatNumber } from '@/lib/format';
import type { Locale } from '@/stores/ui-store';

/** The words a courier record shows; each feature passes its own (components import no feature's messages). */
export interface CourierRecordText {
  recipient: string;
  phone: string;
  governorate: string;
  area: string;
  street: string;
  landmark: string;
  trackingNumber: string;
  handedOver: string;
  statusUpdated: string;
  agreement: string;
  cancellationRequested: string;
  lines: string;
  none: string;
}

/**
 * What the courier needs for one shipment (plan.md §7.8): the recipient,
 * the `+20` phone, the address, and only the lines that left. Shared by the
 * shipping page and the order detail; printable as it stands, with no
 * generated document (specs/010-shipping-tracking research.md R14).
 */
export function CourierRecord({
  shipment,
  status,
  text,
  locale,
  actions,
}: {
  shipment: ShipmentView;
  /** The shipment status in the reader's language. */
  status: string;
  text: CourierRecordText;
  locale: Locale;
  actions?: ReactNode;
}) {
  const recipient = shipment.recipient;
  const governorate = recipient.governorate
    ? (governorateName(recipient.governorate, locale) ?? recipient.governorate)
    : null;
  const none = <span className="text-muted-foreground">{text.none}</span>;
  const row = (label: string, value: ReactNode) => (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2 print:grid-cols-[10rem_minmax(0,1fr)]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  );

  return (
    <article
      aria-label={shipment.courier}
      className="grid gap-3 rounded-lg border p-4 text-sm print:break-inside-avoid print:border-black"
    >
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">{shipment.courier}</h3>
        <Badge variant="outline">{status}</Badge>
        {shipment.cancellationRequested ? (
          <Badge variant="destructive">{text.cancellationRequested}</Badge>
        ) : null}
        {shipment.trackingNumber ? (
          <span className="text-muted-foreground">
            {text.trackingNumber}: <span dir="ltr">{shipment.trackingNumber}</span>
          </span>
        ) : null}
      </header>

      <dl className="grid gap-1.5">
        {row(text.recipient, recipient.recipientName ?? none)}
        {row(text.phone, recipient.phone ? <span dir="ltr">{recipient.phone}</span> : none)}
        {row(text.governorate, governorate ?? none)}
        {row(text.area, recipient.area ?? none)}
        {row(text.street, recipient.street ?? none)}
        {recipient.landmark ? row(text.landmark, recipient.landmark) : null}
      </dl>

      <div className="grid gap-1">
        <h4 className="font-medium">{text.lines}</h4>
        <ul className="grid gap-0.5">
          {shipment.lines.map((line) => {
            const variant = [line.size, line.color].filter(Boolean).join(' / ');
            return (
              <li key={line.orderItemId} className="flex flex-wrap gap-x-2">
                <span>{line.productName}</span>
                {variant ? <span className="text-muted-foreground">{variant}</span> : null}
                <span dir="ltr" className="text-muted-foreground">
                  {line.sku}
                </span>
                <span>× {formatNumber(line.quantity, locale)}</span>
              </li>
            );
          })}
        </ul>
      </div>

      {shipment.customerAgreement ? (
        <p className="text-muted-foreground">
          {text.agreement}: {shipment.customerAgreement.note}
        </p>
      ) : null}

      <p className="text-xs text-muted-foreground">
        {text.handedOver} <span dir="ltr">{shipment.handedOverBy.email}</span> ·{' '}
        {formatDateTime(shipment.handedOverAt, locale)}
        {shipment.statusUpdatedBy && shipment.statusUpdatedAt ? (
          <>
            {' · '}
            {text.statusUpdated} <span dir="ltr">{shipment.statusUpdatedBy.email}</span> ·{' '}
            {formatDateTime(shipment.statusUpdatedAt, locale)}
          </>
        ) : null}
      </p>

      {actions ? <div className="flex flex-wrap gap-2 print:hidden">{actions}</div> : null}
    </article>
  );
}
