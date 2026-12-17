import type {
  CartChangeReason,
  CartLineProblem,
  CartQuote,
  CartQuoteLine,
  OrderConfirmation,
} from '@orderflow/shared';
import type { CartVariant } from '../catalog/storefront.service';

/**
 * The cart and checkout as pure functions (specs/005-storefront-checkout
 * research.md R4, R8). The service loads the variants; every rule about them
 * is here, with fast unit tests. Money is summed in whole piastres.
 */

/** `"450.00"` → 45000n. */
export function piastres(amount: string): bigint {
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
}

/** 45000n → `"450.00"`. */
export function fromPiastres(value: bigint): string {
  const whole = value / 100n;
  const fraction = value % 100n;
  return `${whole}.${fraction.toString().padStart(2, '0')}`;
}

export interface RequestedLine {
  variantId: string;
  quantity: number;
}

function unavailableLine(line: RequestedLine): CartQuoteLine {
  return {
    variantId: line.variantId,
    productId: null,
    name: null,
    size: null,
    color: null,
    imageUrl: null,
    quantity: line.quantity,
    unitPrice: null,
    lineTotal: null,
    stock: null,
    problem: 'unavailable',
  };
}

function problemOf(variant: CartVariant, quantity: number): CartLineProblem | null {
  if (variant.available <= 0) return 'sold_out';
  if (quantity > variant.available) return 'not_enough';
  return null;
}

/**
 * Prices a cart (contracts/http-api.md § the quote). A variant missing from
 * `variants` is not for sale in this store, or is another store's: the same
 * `unavailable` line either way. The exact stock never leaves: only the
 * catalog's label, whose number appears at or below the threshold (R4).
 */
export function quoteLines(
  requested: readonly RequestedLine[],
  variants: readonly CartVariant[],
  shippingFee: string,
): CartQuote {
  const byId = new Map(variants.map((variant) => [variant.variantId, variant]));
  let subtotal = 0n;
  const lines = requested.map((line): CartQuoteLine => {
    const variant = byId.get(line.variantId);
    if (!variant) return unavailableLine(line);
    const problem = problemOf(variant, line.quantity);
    const lineTotal = problem ? null : piastres(variant.unitPrice) * BigInt(line.quantity);
    if (lineTotal !== null) subtotal += lineTotal;
    return {
      variantId: line.variantId,
      productId: variant.productId,
      name: variant.name,
      size: variant.size,
      color: variant.color,
      imageUrl: variant.imageUrl,
      quantity: line.quantity,
      unitPrice: variant.unitPrice,
      lineTotal: lineTotal === null ? null : fromPiastres(lineTotal),
      stock: variant.stock,
      problem,
    };
  });
  return {
    lines,
    subtotal: fromPiastres(subtotal),
    shippingFee,
    total: fromPiastres(subtotal + piastres(shippingFee)),
    ready: lines.every((line) => line.problem === null),
  };
}

export interface ExpectedPrices {
  lines: readonly { variantId: string; unitPrice: string }[];
  shippingFee: string;
}

/**
 * Why the order cannot be created as the customer saw it (research.md R8):
 * each line problem, a unit price that differs from the one shown, and a
 * different fee. Every line's price is compared, so a raise on one line and
 * a cut on another are still caught. Empty when the order may be created.
 */
export function changeReasons(quote: CartQuote, expected: ExpectedPrices): CartChangeReason[] {
  const reasons = new Set<CartChangeReason>();
  const shown = new Map(expected.lines.map((line) => [line.variantId, line.unitPrice]));
  for (const line of quote.lines) {
    if (line.problem) reasons.add(line.problem);
    const seen = shown.get(line.variantId);
    if (line.unitPrice !== null && (seen === undefined || piastres(seen) !== piastres(line.unitPrice))) {
      reasons.add('price_changed');
    }
  }
  if (piastres(expected.shippingFee) !== piastres(quote.shippingFee)) reasons.add('fee_changed');
  return [...reasons];
}

/** A Decimal as Prisma returns it (only `toFixed` is used), or a two-decimal string. */
type Money = { toFixed(decimalPlaces: number): string } | string;

const fixed = (amount: Money) => (typeof amount === 'string' ? amount : amount.toFixed(2));

export interface StoredOrder {
  orderNumber: string;
  createdAt: Date;
  subtotal: Money;
  shippingFee: Money;
  total: Money;
}

export interface StoredItem {
  productName: string;
  size: string | null;
  color: string | null;
  quantity: number;
  unitPrice: Money;
  lineTotal: Money;
}

const text = (value: string | null) => value ?? '';

function byLine(a: StoredItem, b: StoredItem): number {
  return (
    a.productName.localeCompare(b.productName) ||
    text(a.size).localeCompare(text(b.size)) ||
    text(a.color).localeCompare(text(b.color))
  );
}

/**
 * The confirmation, built from what was stored (contracts/http-api.md
 * `OrderConfirmation`), so a repeated checkout answers exactly the same. No
 * name, phone, address, or id (FR-031).
 */
export function toConfirmation(order: StoredOrder, items: readonly StoredItem[]): OrderConfirmation {
  return {
    orderNumber: order.orderNumber,
    createdAt: order.createdAt.toISOString(),
    // Lines share one creation time, so they are ordered by what they are:
    // the first answer and a repeat list them the same way.
    lines: [...items].sort(byLine).map((item) => ({
      name: item.productName,
      size: item.size,
      color: item.color,
      quantity: item.quantity,
      unitPrice: fixed(item.unitPrice),
      lineTotal: fixed(item.lineTotal),
    })),
    subtotal: fixed(order.subtotal),
    shippingFee: fixed(order.shippingFee),
    total: fixed(order.total),
    paymentMethod: 'Cod',
  };
}
