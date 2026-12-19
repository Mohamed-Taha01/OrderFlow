import { z } from 'zod';
import { STOCK_QUANTITY_MAX } from './inventory';
import { dispositionSchema, MANUAL_LINE_MAX_QUANTITY, type OrderDetail } from './orders';
import type {
  DepositStatus,
  DiscrepancyResolution,
  DiscrepancyStatus,
  OrderStatus,
  PickingStatus,
} from './status/values';
import type { StaffBadge } from './status/display';
import { optionalText, requiredText } from './text';

/**
 * The ready list and picking per line (specs/008-ready-list-picking
 * contracts/shared.md). The admin validates the shape; the database decides
 * whether the quantity is short and whether a reason is then required.
 */

/** One pick on one line: whole pieces, 0 up to the line quantity (checked by the API). */
export const recordPickSchema = z.object({
  pickedQuantity: z
    .number({ message: 'invalid' })
    .int({ message: 'invalid' })
    .min(0, { message: 'invalid' })
    .max(MANUAL_LINE_MAX_QUANTITY, { message: 'invalid' }),
  reason: optionalText(200),
});
export type RecordPickInput = z.input<typeof recordPickSchema>;
export type RecordPickBody = z.output<typeof recordPickSchema>;

/**
 * Week 9 (specs/009-fulfillment-close contracts/shared.md). "Adjusted": a
 * signed, non-zero change to the variant's physical quantity, with a reason.
 * Whether it would fall below reserved is the database's call.
 */
export const adjustHeldLineSchema = z.object({
  quantity: z
    .number({ message: 'invalid' })
    .int({ message: 'invalid' })
    .min(-STOCK_QUANTITY_MAX, { message: 'invalid' })
    .max(STOCK_QUANTITY_MAX, { message: 'invalid' })
    .refine((value) => value !== 0, { message: 'invalid' }),
  reason: requiredText(1, 200),
});
export type AdjustHeldLineInput = z.input<typeof adjustHeldLineSchema>;
export type AdjustHeldLineBody = z.output<typeof adjustHeldLineSchema>;

/** "Partial shipment": the customer's agreement, in a short note. */
export const partialShipmentSchema = z.object({ note: requiredText(1, 200) });
export type PartialShipmentInput = z.input<typeof partialShipmentSchema>;
export type PartialShipmentBody = z.output<typeof partialShipmentSchema>;

/**
 * "Line cancelled". A disposition goes only with the last line of an order
 * whose deposit was received; the database decides (week 7 rules).
 */
export const cancelHeldLineSchema = z.object({
  reason: requiredText(1, 200),
  disposition: dispositionSchema,
  dispositionNote: optionalText(200),
});
export type CancelHeldLineInput = z.input<typeof cancelHeldLineSchema>;
export type CancelHeldLineBody = z.output<typeof cancelHeldLineSchema>;

export const readyListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ReadyListQuery = z.output<typeof readyListQuerySchema>;

export interface ReadyOrderRow {
  id: string;
  orderNumber: string;
  customerName: string | null;
  activeLineCount: number;
  pieceCount: number;
  depositStatus: DepositStatus;
  /** When the order became `Ready`: the list is oldest first by this time. */
  readyAt: string;
}

/**
 * One order on the "in preparation" list (specs/009-fulfillment-close FR-032):
 * an order being prepared, or a cancelled one whose stock case is still open.
 * The counts are of lines waiting on each step; the server computes them.
 */
export interface InProgressOrderRow {
  id: string;
  orderNumber: string;
  customerName: string | null;
  orderStatus: OrderStatus;
  badge: StaffBadge;
  preparer: { email: string } | null;
  /** When preparation started: the list is oldest first by this time. */
  since: string | null;
  toPick: number;
  toReview: number;
  toPack: number;
  /** Packed `Open` lines waiting for a shipment (specs/010-shipping-tracking). */
  toShip: number;
  openCases: number;
}

export interface PickingView {
  status: PickingStatus;
  expectedQuantity: number;
  pickedQuantity: number;
  by: { email: string };
  at: string;
}

export interface DiscrepancyView {
  status: DiscrepancyStatus;
  expectedQuantity: number;
  actualQuantity: number;
  reason: string;
  reportedBy: { email: string };
  reportedAt: string;
  resolution: DiscrepancyResolution | null;
  resolvedBy: { email: string } | null;
  resolvedAt: string | null;
  /** The customer's agreement, for a partial shipment. */
  note: string | null;
}

/** The variant's balance, from the server: available = physical − reserved. */
export interface StockView {
  physical: number;
  reserved: number;
  available: number;
}

/** Who reviewed or packed a line, and when. */
export interface LineProgressView {
  by: { email: string };
  at: string;
}

export interface PreparationLineView {
  orderItemId: string;
  latestPick: PickingView | null;
  /** A `Picked` record exists: the line is final for picking. */
  picked: boolean;
  /** The open case, or failing that the latest resolved one. */
  case: DiscrepancyView | null;
  review: LineProgressView | null;
  packing: LineProgressView | null;
  /** The variant's balance while the case is open, so an adjustment can be judged. */
  stock: StockView | null;
}

export interface PreparationView {
  order: OrderDetail;
  lines: PreparationLineView[];
  /** The store's "reviewer must be a different person" setting. */
  reviewerMustDiffer: boolean;
}

export type PreparationOutcome =
  | 'started'
  | 'taken_over'
  | 'picked'
  | 'held'
  | 'reviewed'
  | 'packed'
  | 'returned'
  | 'adjusted'
  | 'partial_agreed'
  | 'line_cancelled'
  | 'order_cancelled'
  | 'case_closed';

export interface PreparationActionResult {
  outcome: PreparationOutcome;
  preparation: PreparationView;
}
