import { z } from 'zod';
import type { StaffBadge } from './status/display';
import type { LineStatus, OrderStatus, ShipmentStatus } from './status/values';
import { idSchema, optionalText, requiredText } from './text';

/**
 * Shipping: handover, delivery, and the courier record
 * (specs/010-shipping-tracking contracts/shared.md § shipments.ts). The admin
 * validates the shape; the database decides which lines may leave and
 * whether the customer's agreement is needed (research.md R4, R5).
 */

export const SHIPMENT_MAX_LINES = 100;

export const handOverSchema = z.object({
  courier: requiredText(1, 80),
  trackingNumber: optionalText(80),
  lines: z
    .array(
      z.object({
        orderItemId: idSchema,
        quantity: z.number({ message: 'invalid' }).int({ message: 'invalid' }).positive({ message: 'invalid' }),
      }),
      { message: 'invalid' },
    )
    .min(1, { message: 'invalid' })
    .max(SHIPMENT_MAX_LINES, { message: 'invalid' }),
  customerAgreementNote: optionalText(300),
  expectedUpdatedAt: z.iso.datetime({ message: 'invalid' }).optional(),
});
export type HandOverInput = z.input<typeof handOverSchema>;
export type HandOverBody = z.output<typeof handOverSchema>;

export const SHIPMENT_STATUS_UPDATES = ['Delivered', 'Failed'] as const;
export type ShipmentStatusUpdate = (typeof SHIPMENT_STATUS_UPDATES)[number];

export const shipmentStatusUpdateSchema = z.object({
  status: z.enum(SHIPMENT_STATUS_UPDATES, { message: 'invalid' }),
  expectedUpdatedAt: z.iso.datetime({ message: 'invalid' }).optional(),
});
export type ShipmentStatusUpdateBody = z.output<typeof shipmentStatusUpdateSchema>;

/** What the courier needs: from the order's stored customer and address (§7.8). */
export interface CourierRecord {
  recipientName: string | null;
  phone: string | null;
  governorate: string | null;
  area: string | null;
  street: string | null;
  landmark: string | null;
}

export interface ShipmentLineView {
  orderItemId: string;
  productName: string;
  sku: string;
  size: string | null;
  color: string | null;
  quantity: number;
}

export interface ShipmentView {
  id: string;
  status: ShipmentStatus;
  courier: string;
  trackingNumber: string | null;
  handedOverBy: { email: string };
  handedOverAt: string;
  statusUpdatedBy: { email: string } | null;
  statusUpdatedAt: string | null;
  customerAgreement: { by: { email: string }; at: string; note: string } | null;
  cancellationRequested: boolean;
  recipient: CourierRecord;
  lines: ShipmentLineView[];
}

export interface ShippingLineView extends ShipmentLineView {
  lineStatus: LineStatus;
  reviewed: boolean;
  packed: boolean;
  /** Packed and `Open`: may go on a shipment now. */
  shippable: boolean;
  /** A week-9 partial-shipment agreement on this line's case, to pre-fill the note. */
  partialAgreementNote: string | null;
}

export interface ShippingView {
  orderId: string;
  orderNumber: string;
  orderStatus: OrderStatus;
  badge: StaffBadge;
  updatedAt: string;
  lines: ShippingLineView[];
  shipments: ShipmentView[];
}

export type ShipmentOutcome = 'handed_over' | 'delivered' | 'failed';

export interface ShipmentActionResult {
  outcome: ShipmentOutcome;
  shipmentId: string;
  shipping: ShippingView;
}

export interface CourierSuggestions {
  items: string[];
}

/**
 * Whether shipping `chosen` leaves a non-cancelled, unshipped line behind, so
 * the customer's agreement is required (§7.7, research.md R5).
 */
export function agreementNeeded(
  lines: readonly Pick<ShippingLineView, 'orderItemId' | 'lineStatus'>[],
  chosen: ReadonlySet<string>,
): boolean {
  return lines.some(
    (line) => (line.lineStatus === 'Open' || line.lineStatus === 'Held') && !chosen.has(line.orderItemId),
  );
}

/** The moves a shipment allows (§6.3): `Delivered` is final. */
export function shipmentStatusActions(status: ShipmentStatus): readonly ShipmentStatusUpdate[] {
  switch (status) {
    case 'HandedOver':
      return ['Delivered', 'Failed'];
    case 'Failed':
      return ['Delivered'];
    case 'Delivered':
      return [];
  }
}
