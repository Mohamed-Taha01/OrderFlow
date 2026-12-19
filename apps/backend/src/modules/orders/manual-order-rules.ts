import type {
  EditLine,
  LineStatus,
  ManualLine,
  ManualOrderQuote,
  MissingField,
  OrderStatus,
} from '@orderflow/shared';
import type { CartVariant } from '../catalog/storefront.service';
import { fromPiastres, piastres } from './checkout-rules';
import type { HistoryRow, NewLine } from './order-writing';

/**
 * Staff orders as pure functions (specs/006-admin-orders research.md R3, R4,
 * R7, R10). The service loads the order and the catalog, then checks these
 * rules before it writes anything. Money is summed in whole piastres.
 */

/** What the catalog says about a variant that is for sale now. */
export type PricedVariant = Pick<
  CartVariant,
  'variantId' | 'name' | 'sku' | 'size' | 'color' | 'unitPrice' | 'available'
>;

/** A line as stored, money as two-decimal strings. */
export interface StoredLine {
  id: string;
  variantId: string;
  productName: string;
  sku: string;
  size: string | null;
  color: string | null;
  catalogUnitPrice: string;
  unitPrice: string;
  priceOverrideReason: string | null;
  quantity: number;
  lineTotal: string;
  lineStatus: LineStatus;
}

export type RuleCode =
  | 'variant_not_found'
  | 'variant_changed'
  | 'line_not_found'
  | 'last_line'
  | 'order_incomplete'
  | 'order_locked';

/** A rule the request breaks. `index` points at the line; `fields` lists missing items. */
export class RuleError extends Error {
  constructor(
    readonly code: RuleCode,
    readonly index: number | null = null,
    readonly fields: readonly MissingField[] = [],
  ) {
    super(code);
  }
}

/** The price of one line: a manual price differing from the catalog's needs its reason (FR-016). */
function priceOf(
  request: {
    quantity: number;
    unitPrice: string | null;
    priceReason: string | null;
  },
  catalogUnitPrice: string,
) {
  const manual =
    request.unitPrice !== null &&
    piastres(request.unitPrice) !== piastres(catalogUnitPrice)
      ? request.unitPrice
      : null;
  const unitPrice = manual ?? catalogUnitPrice;
  return {
    catalogUnitPrice,
    unitPrice,
    priceOverrideReason: manual === null ? null : request.priceReason,
    lineTotal: fromPiastres(piastres(unitPrice) * BigInt(request.quantity)),
  };
}

export interface AddedLine extends NewLine {
  id: string;
}

function addLine(
  request: ManualLine,
  variant: PricedVariant,
  id: string,
): AddedLine {
  return {
    id,
    variantId: variant.variantId,
    productName: variant.name,
    sku: variant.sku,
    size: variant.size,
    color: variant.color,
    quantity: request.quantity,
    ...priceOf(request, variant.unitPrice),
  };
}

/** New lines, each priced and snapshotted. A variant not for sale is refused with its index. */
export function newLines(
  requested: readonly ManualLine[],
  variants: readonly PricedVariant[],
  newId: () => string,
): AddedLine[] {
  const byId = new Map(variants.map((variant) => [variant.variantId, variant]));
  return requested.map((request, index) => {
    const variant = byId.get(request.variantId);
    if (!variant) throw new RuleError('variant_not_found', index);
    return addLine(request, variant, newId());
  });
}

/** The totals preview (contracts/http-api.md § quote). Availability is shown, never enforced. */
export function quoteManual(
  requested: readonly ManualLine[],
  variants: readonly PricedVariant[],
  shippingFee: string,
): ManualOrderQuote {
  const byId = new Map(variants.map((variant) => [variant.variantId, variant]));
  let subtotal = 0n;
  const lines = requested.map((request) => {
    const variant = byId.get(request.variantId);
    if (!variant) {
      return {
        variantId: request.variantId,
        quantity: request.quantity,
        catalogUnitPrice: null,
        unitPrice: null,
        lineTotal: null,
        available: null,
        problem: 'not_for_sale' as const,
      };
    }
    const price = priceOf(request, variant.unitPrice);
    subtotal += piastres(price.lineTotal);
    return {
      variantId: request.variantId,
      quantity: request.quantity,
      catalogUnitPrice: price.catalogUnitPrice,
      unitPrice: price.unitPrice,
      lineTotal: price.lineTotal,
      available: variant.available,
      problem: null,
    };
  });
  return {
    lines,
    subtotal: fromPiastres(subtotal),
    shippingFee,
    total: fromPiastres(subtotal + piastres(shippingFee)),
  };
}

/** Subtotal of the lines that are not cancelled, and subtotal plus the fee (E-10). */
export function totals(
  lines: readonly { lineTotal: string; lineStatus: LineStatus }[],
  shippingFee: string,
): { subtotal: string; total: string } {
  const subtotal = lines
    .filter((line) => line.lineStatus !== 'Cancelled')
    .reduce((sum, line) => sum + piastres(line.lineTotal), 0n);
  return {
    subtotal: fromPiastres(subtotal),
    total: fromPiastres(subtotal + piastres(shippingFee)),
  };
}

/**
 * Balance due after an edit: the total less a received deposit
 * (plan.md §7.4, specs/007-order-confirmation research.md R13). A requested
 * deposit not yet received does not lower it.
 */
export function balanceDue(
  total: string,
  deposit: { status: string; amount: string | null },
): string {
  return deposit.status === 'Received' && deposit.amount !== null
    ? fromPiastres(piastres(total) - piastres(deposit.amount))
    : total;
}

/**
 * The status after a save: a new or draft order is `Draft` while something
 * is missing, else `AwaitingConfirmation`. An order awaiting confirmation
 * never goes back (plan.md §6.1); any later status cannot be edited (BR-07).
 */
export function decideStatus(
  current: OrderStatus | null,
  missing: readonly MissingField[],
): OrderStatus {
  if (current === null || current === 'Draft')
    return missing.length > 0 ? 'Draft' : 'AwaitingConfirmation';
  if (current === 'AwaitingConfirmation') {
    if (missing.length > 0)
      throw new RuleError('order_incomplete', null, missing);
    return current;
  }
  throw new RuleError('order_locked');
}

export interface LineUpdate {
  before: StoredLine;
  after: {
    quantity: number;
    catalogUnitPrice: string;
    unitPrice: string;
    priceOverrideReason: string | null;
    lineTotal: string;
  };
}

export interface EditPlan {
  added: AddedLine[];
  updated: LineUpdate[];
  removed: StoredLine[];
  /** Every line still open after the edit, for the totals and the missing list. */
  active: { id: string; lineTotal: string; lineStatus: LineStatus }[];
}

/**
 * What an edit does to the lines (research.md R4, R7). A line sent with its
 * id is kept and repriced; a line sent without one is added; an open line not
 * sent is removed. A catalog-priced line takes today's price when its variant
 * is still for sale, and keeps its snapshot otherwise.
 */
export function diffEdit(
  stored: readonly StoredLine[],
  requested: readonly EditLine[],
  variants: readonly PricedVariant[],
  status: OrderStatus,
  newId: () => string,
): EditPlan {
  const byVariant = new Map(
    variants.map((variant) => [variant.variantId, variant]),
  );
  const open = new Map(
    stored
      .filter((line) => line.lineStatus === 'Open')
      .map((line) => [line.id, line]),
  );
  const kept = new Set<string>();
  const plan: EditPlan = { added: [], updated: [], removed: [], active: [] };

  requested.forEach((request, index) => {
    if (request.id === null) {
      const variant = byVariant.get(request.variantId);
      if (!variant) throw new RuleError('variant_not_found', index);
      const added = addLine(request, variant, newId());
      plan.added.push(added);
      plan.active.push({
        id: added.id,
        lineTotal: added.lineTotal,
        lineStatus: 'Open',
      });
      return;
    }
    const before = open.get(request.id);
    if (!before) throw new RuleError('line_not_found', index);
    if (before.variantId !== request.variantId)
      throw new RuleError('variant_changed', index);
    kept.add(before.id);

    const catalog =
      byVariant.get(before.variantId)?.unitPrice ?? before.catalogUnitPrice;
    const after = { quantity: request.quantity, ...priceOf(request, catalog) };
    const changed =
      after.quantity !== before.quantity ||
      after.catalogUnitPrice !== before.catalogUnitPrice ||
      after.unitPrice !== before.unitPrice ||
      after.priceOverrideReason !== before.priceOverrideReason;
    if (changed) plan.updated.push({ before, after });
    plan.active.push({
      id: before.id,
      lineTotal: after.lineTotal,
      lineStatus: 'Open',
    });
  });

  plan.removed = [...open.values()].filter((line) => !kept.has(line.id));
  if (
    status === 'AwaitingConfirmation' &&
    open.size > 0 &&
    plan.active.length === 0
  ) {
    throw new RuleError('last_line');
  }
  return plan;
}

export type DetailPart = 'customer' | 'address' | 'notes';

export interface OrderDetails {
  fullName: string | null;
  phone: string | null;
  governorate: string | null;
  area: string | null;
  street: string | null;
  landmark: string | null;
  notes: string | null;
}

/** Which parts of the order's details an edit changed, in a fixed order. */
export function detailsChanged(
  before: OrderDetails,
  after: OrderDetails,
): DetailPart[] {
  const differs = (keys: (keyof OrderDetails)[]) =>
    keys.some((key) => before[key] !== after[key]);
  const parts: DetailPart[] = [];
  if (differs(['fullName', 'phone'])) parts.push('customer');
  if (differs(['governorate', 'area', 'street', 'landmark']))
    parts.push('address');
  if (differs(['notes'])) parts.push('notes');
  return parts;
}

/**
 * The history an edit writes (research.md R10): which parts changed, each
 * line event, and the status change. Values of name, phone, and address are
 * never written. A catalog-only reprice writes nothing.
 */
export function editHistoryRows(
  orderId: string,
  parts: readonly DetailPart[],
  plan: EditPlan,
  before: OrderStatus,
  after: OrderStatus,
): HistoryRow[] {
  const rows: HistoryRow[] = parts.map((field) => ({
    subject: 'Order',
    subjectId: orderId,
    field,
    oldStatus: null,
    newStatus: 'Edited',
  }));
  for (const line of plan.removed) {
    rows.push({
      subject: 'Line',
      subjectId: line.id,
      field: 'status',
      oldStatus: 'Open',
      newStatus: 'Cancelled',
      reason: 'removed_before_confirmation',
    });
  }
  for (const { before: line, after: next } of plan.updated) {
    if (next.quantity !== line.quantity) {
      rows.push({
        subject: 'Line',
        subjectId: line.id,
        field: 'quantity',
        oldStatus: String(line.quantity),
        newStatus: String(next.quantity),
      });
    }
    const manualChanged =
      line.priceOverrideReason !== null || next.priceOverrideReason !== null;
    if (
      manualChanged &&
      (next.unitPrice !== line.unitPrice ||
        next.priceOverrideReason !== line.priceOverrideReason)
    ) {
      rows.push({
        subject: 'Line',
        subjectId: line.id,
        field: 'unit_price',
        oldStatus: line.unitPrice,
        newStatus: next.unitPrice,
        reason: next.priceOverrideReason,
      });
    }
  }
  for (const line of plan.added) {
    rows.push({
      subject: 'Line',
      subjectId: line.id,
      field: 'status',
      oldStatus: null,
      newStatus: 'Open',
    });
  }
  if (before !== after) {
    rows.push({
      subject: 'Order',
      subjectId: orderId,
      field: 'status',
      oldStatus: before,
      newStatus: after,
    });
  }
  return rows;
}
