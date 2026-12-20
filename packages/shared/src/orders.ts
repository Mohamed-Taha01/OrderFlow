import { z } from 'zod';
import { governorateSchema } from './governorates';
import { egyptianPhoneSchema } from './phone';
import type { ShipmentView } from './shipments';
import type { StaffBadge } from './status/display';
import {
  type CollectionStatus,
  CONTACT_RESULTS,
  type ContactResult,
  DEPOSIT_DISPOSITIONS,
  type DepositDisposition,
  type DepositStatus,
  type LineStatus,
  ORDER_SOURCES,
  ORDER_STATUSES,
  type OrderSource,
  type OrderStatus,
} from './status/values';
import { idSchema, missingOr, optionalText, requiredText } from './text';

/**
 * The admin orders contract (specs/006-admin-orders contracts/shared.md).
 * The admin validates early; the API decides. Messages are codes the admin
 * translates in features/admin/orders/messages.ts.
 */

export const MANUAL_ORDER_MAX_LINES = 50;
export const MANUAL_LINE_MAX_QUANTITY = 999;
export const ORDER_LIST_PAGE_SIZE = 25;

/** Every source but `Storefront`: staff never type in a storefront order (BR-12). */
export const MANUAL_SOURCES = [
  'WhatsApp',
  'Instagram',
  'Facebook',
  'Phone',
  'Other',
] as const;
export type ManualSource = (typeof MANUAL_SOURCES)[number];

/** What a draft may lack, in the order staff see them (research.md R3). */
export const MISSING_FIELDS = [
  'full_name',
  'phone',
  'governorate',
  'area',
  'street',
  'lines',
] as const;
export type MissingField = (typeof MISSING_FIELDS)[number];

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

/** A staff price: up to two decimals, zero or more; normalized to two decimals. */
const manualPriceSchema = z
  .string({ message: 'money_invalid' })
  .trim()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, { message: 'money_invalid' })
  .transform((value) => {
    const [whole, fraction = ''] = value.split('.');
    return `${BigInt(whole).toString()}.${fraction.padEnd(2, '0')}`;
  });

/**
 * Each field may be missing (null, absent, or only spaces) on a draft;
 * a present value must be valid (research.md R3).
 */
export const manualCustomerSchema = z
  .object({
    fullName: missingOr(requiredText(2, 100)),
    phone: missingOr(egyptianPhoneSchema),
    governorate: missingOr(governorateSchema),
    area: missingOr(requiredText(1, 200)),
    street: missingOr(requiredText(1, 200)),
    landmark: optionalText(200),
  })
  .default({
    fullName: null,
    phone: null,
    governorate: null,
    area: null,
    street: null,
    landmark: null,
  });
export type ManualCustomer = z.output<typeof manualCustomerSchema>;

const lineFields = {
  variantId: idSchema,
  quantity: z
    .number({ message: 'invalid_quantity' })
    .int({ message: 'invalid_quantity' })
    .min(1, { message: 'invalid_quantity' })
    .max(MANUAL_LINE_MAX_QUANTITY, { message: 'invalid_quantity' }),
  unitPrice: manualPriceSchema.nullish().transform((value) => value ?? null),
  priceReason: optionalText(200),
};

/** A manual price needs a reason; a reason with no manual price is dropped. */
function priceNeedsReason<
  T extends { unitPrice: string | null; priceReason: string | null },
>(line: T, ctx: z.RefinementCtx): T {
  if (line.unitPrice !== null && line.priceReason === null) {
    ctx.addIssue({
      code: 'custom',
      message: 'reason_required',
      path: ['priceReason'],
    });
  }
  return line.unitPrice === null ? { ...line, priceReason: null } : line;
}

export const manualLineSchema = z
  .object(lineFields)
  .transform(priceNeedsReason);
export type ManualLineInput = z.input<typeof manualLineSchema>;
export type ManualLine = z.output<typeof manualLineSchema>;

export const editLineSchema = z
  .object({
    id: idSchema.nullish().transform((value) => value ?? null),
    ...lineFields,
  })
  .transform(priceNeedsReason);
export type EditLineInput = z.input<typeof editLineSchema>;
export type EditLine = z.output<typeof editLineSchema>;

/**
 * At most 50 lines. Two lines of one variant at the same price are one line
 * (the form merges them); two edits of one line id are refused.
 */
function linesSchema<
  T extends z.ZodType<{
    variantId: string;
    unitPrice: string | null;
    id?: string | null;
  }>,
>(line: T) {
  return z
    .array(line, { message: 'required' })
    .max(MANUAL_ORDER_MAX_LINES, { message: 'too_many_lines' })
    .default([])
    .superRefine((lines, ctx) => {
      const prices = new Set<string>();
      const ids = new Set<string>();
      lines.forEach((entry, index) => {
        const key = `${entry.variantId}@${entry.unitPrice ?? 'catalog'}`;
        if (prices.has(key)) {
          ctx.addIssue({
            code: 'custom',
            message: 'duplicate_line',
            path: [index, 'variantId'],
          });
        }
        prices.add(key);
        if (entry.id) {
          if (ids.has(entry.id))
            ctx.addIssue({
              code: 'custom',
              message: 'duplicate_line',
              path: [index, 'id'],
            });
          ids.add(entry.id);
        }
      });
    });
}

// ---------------------------------------------------------------------------
// Requests (contracts/http-api.md)
// ---------------------------------------------------------------------------

export const orderQuoteRequestSchema = z.object({
  lines: linesSchema(manualLineSchema),
});
export type OrderQuoteRequestInput = z.input<typeof orderQuoteRequestSchema>;
export type OrderQuoteRequest = z.output<typeof orderQuoteRequestSchema>;

export const createManualOrderSchema = z.object({
  creationKey: idSchema,
  source: z.enum(MANUAL_SOURCES, { message: 'invalid_source' }),
  customer: manualCustomerSchema,
  notes: optionalText(500),
  lines: linesSchema(manualLineSchema),
});
export type CreateManualOrderInput = z.input<typeof createManualOrderSchema>;
export type CreateManualOrder = z.output<typeof createManualOrderSchema>;

export const editOrderSchema = z.object({
  expectedUpdatedAt: z.iso.datetime({ message: 'required' }),
  customer: manualCustomerSchema,
  notes: optionalText(500),
  lines: linesSchema(editLineSchema),
});
export type EditOrderInput = z.input<typeof editOrderSchema>;
export type EditOrder = z.output<typeof editOrderSchema>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dateSchema = z
  .string()
  .regex(DATE, { message: 'invalid_date' })
  .refine(
    (value) => {
      const date = new Date(`${value}T00:00:00Z`);
      return (
        !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
      );
    },
    { message: 'invalid_date' },
  );

/** A query value that may come once or repeated (`status=a&status=b`). */
function many<T extends z.ZodType<string>>(item: T) {
  return z
    .union([item, z.array(item)])
    .optional()
    .transform((value) =>
      value === undefined ? [] : Array.isArray(value) ? value : [value],
    );
}

/**
 * The six order counters of the dashboard (plan.md §13.2,
 * specs/011-daily-dashboard research.md R1). The rule behind each name lives
 * once, in the API, and serves both the counter and the filtered list.
 */
export const ORDER_QUEUES = [
  'awaiting_confirmation',
  'awaiting_deposit',
  'ready',
  'in_fulfillment',
  'on_hold',
  'out_for_delivery',
] as const;
export type OrderQueue = (typeof ORDER_QUEUES)[number];

export const orderListQuerySchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(100, { message: 'too_long' })
      .optional()
      .transform((value) => (value ? value : null)),
    status: many(z.enum(ORDER_STATUSES)),
    source: many(z.enum(ORDER_SOURCES)),
    from: dateSchema.optional().transform((value) => value ?? null),
    to: dateSchema.optional().transform((value) => value ?? null),
    queue: z
      .enum(ORDER_QUEUES)
      .optional()
      .transform((value) => value ?? null),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: 'invalid_range',
    path: ['to'],
  });
export type OrderListQueryInput = z.input<typeof orderListQuerySchema>;
export type OrderListQuery = z.output<typeof orderListQuerySchema>;

export const customerLookupQuerySchema = z.object({
  phone: z
    .string({ message: 'required' })
    .trim()
    .min(1, { message: 'required' })
    .pipe(egyptianPhoneSchema),
});
export type CustomerLookupQuery = z.output<typeof customerLookupQuerySchema>;

// ---------------------------------------------------------------------------
// Confirmation, deposit, and cancellation (specs/007-order-confirmation
// contracts/shared.md, data-model.md § Validation)
// ---------------------------------------------------------------------------

const expectedUpdatedAtSchema = z.iso.datetime({ message: 'required' });

/** A deposit: more than zero, two decimals at most, normalized to two decimals. */
const depositAmountSchema = manualPriceSchema.refine(
  (value) => Number(value) > 0,
  { message: 'money_invalid' },
);

export const depositInputSchema = z.object({
  amount: depositAmountSchema,
  channel: requiredText(1, 60),
  reference: optionalText(100),
});
export type DepositInput = z.output<typeof depositInputSchema>;

/** A deposit disposition, or null: shared by every cancellation body. */
export const dispositionSchema = z
  .enum(DEPOSIT_DISPOSITIONS, { message: 'invalid_disposition' })
  .nullish()
  .transform((value) => value ?? null);

/** The body of every action that carries nothing else (reservation, withdraw, receive). */
export const orderActionSchema = z.object({
  expectedUpdatedAt: expectedUpdatedAtSchema,
});
export type OrderActionInput = z.input<typeof orderActionSchema>;
export type OrderActionBody = z.output<typeof orderActionSchema>;

/**
 * One call. A deposit request goes only with `Confirmed`; a disposition only
 * with `Refused`, for a deposit already received (E-18).
 */
export const contactAttemptSchema = z
  .object({
    expectedUpdatedAt: expectedUpdatedAtSchema,
    result: z.enum(CONTACT_RESULTS, { message: 'invalid_result' }),
    notes: optionalText(500),
    deposit: depositInputSchema.nullish().transform((value) => value ?? null),
    disposition: dispositionSchema,
    dispositionNote: optionalText(200),
  })
  .superRefine((body, ctx) => {
    if (body.deposit && body.result !== 'Confirmed') {
      ctx.addIssue({ code: 'custom', message: 'not_allowed', path: ['deposit'] });
    }
    if (body.disposition && body.result !== 'Refused') {
      ctx.addIssue({ code: 'custom', message: 'not_allowed', path: ['disposition'] });
    }
  });
export type ContactAttemptInput = z.input<typeof contactAttemptSchema>;
export type ContactAttemptBody = z.output<typeof contactAttemptSchema>;

export const setDepositSchema = orderActionSchema.extend(depositInputSchema.shape);
export type SetDepositInput = z.input<typeof setDepositSchema>;
export type SetDepositBody = z.output<typeof setDepositSchema>;

export const cancelOrderSchema = z.object({
  expectedUpdatedAt: expectedUpdatedAtSchema,
  reason: requiredText(1, 200),
  disposition: dispositionSchema,
  dispositionNote: optionalText(200),
});
export type CancelOrderInput = z.input<typeof cancelOrderSchema>;
export type CancelOrderBody = z.output<typeof cancelOrderSchema>;

/** One unshipped line, under `orders.cancel` (specs/010-shipping-tracking E-21). */
export const cancelLineSchema = z.object({
  reason: requiredText(1, 200),
  disposition: dispositionSchema,
  dispositionNote: optionalText(200),
});
export type CancelLineInput = z.input<typeof cancelLineSchema>;
export type CancelLineBody = z.output<typeof cancelLineSchema>;

export type OrderActionOutcome =
  | 'ready'
  | 'awaiting_deposit'
  | 'shortage'
  | 'not_for_sale'
  | 'recorded'
  | 'updated'
  | 'cancelled'
  // specs/010-shipping-tracking: one line cancelled, or the last one, which
  // cancels the order.
  | 'line_cancelled'
  | 'order_cancelled';

/** A line the reservation could not take, and why (research.md R5). */
export interface ReservationProblemLine {
  orderItemId: string;
  wanted: number;
  available: number;
}

export interface OrderActionResult {
  outcome: OrderActionOutcome;
  lines: ReservationProblemLine[];
  order: OrderDetail;
}

export interface ContactAttemptView {
  result: ContactResult;
  notes: string | null;
  at: string;
  by: { email: string };
}

export interface DepositView {
  status: DepositStatus;
  amount: string | null;
  channel: string | null;
  reference: string | null;
  receivedBy: { email: string } | null;
  receivedAt: string | null;
  disposition: DepositDisposition | null;
}

// ---------------------------------------------------------------------------
// Completeness (research.md R3)
// ---------------------------------------------------------------------------

type CustomerKey = 'fullName' | 'phone' | 'governorate' | 'area' | 'street';
const CUSTOMER_MISSING: readonly [CustomerKey, MissingField][] = [
  ['fullName', 'full_name'],
  ['phone', 'phone'],
  ['governorate', 'governorate'],
  ['area', 'area'],
  ['street', 'street'],
];

/** What the order still lacks before it can await confirmation, in a fixed order. */
export function missingFields(order: {
  customer: Partial<Record<CustomerKey, string | null | undefined>>;
  activeLineCount: number;
}): MissingField[] {
  const missing: MissingField[] = CUSTOMER_MISSING.filter(
    ([key]) => !order.customer[key]?.trim(),
  ).map(([, field]) => field);
  if (order.activeLineCount < 1) missing.push('lines');
  return missing;
}

// ---------------------------------------------------------------------------
// Answers (contracts/http-api.md)
// ---------------------------------------------------------------------------

export interface OrderRow {
  id: string;
  orderNumber: string;
  createdAt: string;
  customerName: string | null;
  customerPhone: string | null;
  source: OrderSource;
  orderStatus: OrderStatus;
  badge: StaffBadge;
  activeLineCount: number;
  total: string;
}

export interface OrderLineView {
  id: string;
  variantId: string;
  imageUrl: string | null;
  productName: string;
  sku: string;
  size: string | null;
  color: string | null;
  quantity: number;
  catalogUnitPrice: string;
  unitPrice: string;
  priceReason: string | null;
  lineTotal: string;
  lineStatus: LineStatus;
  /** Whether the variant can still be added to an order today. */
  forSale: boolean;
  /**
   * Physical minus reserved for an open line while the order awaits
   * confirmation, otherwise null (specs/007-order-confirmation research.md R10).
   */
  available: number | null;
  /** Review "passed" is recorded on the line (specs/009-fulfillment-close). */
  reviewed: boolean;
  packed: boolean;
  /**
   * `Open` or `Held` on a `Ready` or `InFulfillment` order: may be cancelled
   * on its own under `orders.cancel` (specs/010-shipping-tracking E-21).
   */
  cancellable: boolean;
}

export type TimelineEvent =
  | 'created'
  | 'status_changed'
  | 'customer_edited'
  | 'address_edited'
  | 'notes_edited'
  | 'line_added'
  | 'line_removed'
  | 'line_quantity_changed'
  | 'line_price_changed'
  | 'contact_attempt'
  | 'reserved'
  | 'released'
  | 'reservation_refused'
  | 'deposit_requested'
  | 'deposit_corrected'
  | 'deposit_withdrawn'
  | 'deposit_received'
  | 'deposit_disposition'
  | 'preparation_taken_over'
  | 'line_picked'
  | 'line_short'
  | 'line_held'
  | 'line_reviewed'
  | 'line_packed'
  | 'discrepancy_resolved'
  | 'stock_adjusted'
  | 'handed_over'
  | 'line_shipped'
  | 'shipment_delivered'
  | 'shipment_failed'
  | 'cancellation_requested';

export type TimelineActor =
  { kind: 'member'; email: string } | { kind: 'customer' };

export interface TimelineEntry {
  at: string;
  actor: TimelineActor;
  event: TimelineEvent;
  lineId: string | null;
  from: string | null;
  to: string | null;
  reason: string | null;
}

export interface PreparerView {
  by: { id: string; email: string };
  since: string;
}

export interface OrderCustomerView {
  fullName: string | null;
  phone: string | null;
  governorate: string | null;
  area: string | null;
  street: string | null;
  landmark: string | null;
}

export interface OrderDetail {
  id: string;
  orderNumber: string;
  source: OrderSource;
  orderStatus: OrderStatus;
  badge: StaffBadge;
  missingFields: MissingField[];
  createdAt: string;
  updatedAt: string;
  createdBy: { email: string } | null;
  customer: OrderCustomerView;
  notes: string | null;
  lines: OrderLineView[];
  subtotal: string;
  shippingFee: string;
  total: string;
  balanceDue: string;
  deposit: DepositView;
  /** Whether a `Confirmed` call exists, and the newest call. */
  contact: { confirmed: boolean; latest: ContactAttemptView | null };
  collection: { status: CollectionStatus };
  /** Each shipment with its courier record (specs/010-shipping-tracking). */
  shipments: ShipmentView[];
  hasShipment: boolean;
  /** Once a shipment is delivered, the whole order can no longer be cancelled (E-21). */
  hasDeliveredShipment: boolean;
  /**
   * The current preparer and since when, from the first start or the latest
   * takeover; null before preparation (specs/008-ready-list-picking R12).
   */
  preparation: PreparerView | null;
  timeline: TimelineEntry[];
  /** `Draft` or `AwaitingConfirmation`: customer, address, and lines may change. */
  editable: boolean;
}

export type ManualQuoteProblem = 'not_for_sale';

export interface ManualOrderQuoteLine {
  variantId: string;
  quantity: number;
  catalogUnitPrice: string | null;
  unitPrice: string | null;
  lineTotal: string | null;
  available: number | null;
  problem: ManualQuoteProblem | null;
}

export interface ManualOrderQuote {
  lines: ManualOrderQuoteLine[];
  subtotal: string;
  shippingFee: string;
  total: string;
}

export type CustomerLookup =
  { found: false } | { found: true; fullName: string; orderCount: number };
