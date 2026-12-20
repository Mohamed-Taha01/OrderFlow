import { z } from 'zod';
import type { StockMovementType } from './status';
import type { Page } from './catalog';

/**
 * Stock rules shared by the API and the admin forms
 * (specs/003-product-catalog/contracts/shared.md § Inventory).
 */

/** The largest quantity one entry may carry: anything bigger is likely a typo (FR-026). */
export const STOCK_QUANTITY_MAX = 100_000;

/** A whole count of units, `min` to 100,000; anything else is `quantity_invalid`. */
export function stockQuantitySchema(min: number) {
  return z
    .number({ message: 'quantity_invalid' })
    .int({ message: 'quantity_invalid' })
    .min(min, { message: 'quantity_invalid' })
    .max(STOCK_QUANTITY_MAX, { message: 'quantity_invalid' });
}

/** US2: the units on the shelf before the store starts selling. 0 writes nothing. */
export const openingBalanceSchema = z.object({ quantity: stockQuantitySchema(0) });
export type OpeningBalanceInput = z.input<typeof openingBalanceSchema>;
export type OpeningBalance = z.output<typeof openingBalanceSchema>;

/** US3: what arrived from a supplier, all lines or none (FR-022). */
export const goodsReceiptSchema = z
  .object({
    note: z
      .string()
      .trim()
      .max(200, { message: 'note_too_long' })
      .nullish()
      .transform((value) => value || null),
    lines: z
      .array(z.object({ variantId: z.uuid({ message: 'variant_invalid' }), quantity: stockQuantitySchema(1) }))
      .min(1, { message: 'lines_required' })
      .max(50, { message: 'too_many_lines' }),
  })
  .superRefine((receipt, ctx) => {
    const seen = new Set<string>();
    receipt.lines.forEach((line, index) => {
      if (seen.has(line.variantId)) {
        ctx.addIssue({ code: 'custom', message: 'duplicate_variant', path: ['lines', index, 'variantId'] });
      }
      seen.add(line.variantId);
    });
  });
export type GoodsReceiptInput = z.input<typeof goodsReceiptSchema>;
export type GoodsReceipt = z.output<typeof goodsReceiptSchema>;

/** US7: a signed correction with a reason that shows in the history (FR-027). */
export const adjustmentSchema = z.object({
  quantity: z
    .number({ message: 'quantity_invalid' })
    .int({ message: 'quantity_invalid' })
    .min(-STOCK_QUANTITY_MAX, { message: 'quantity_invalid' })
    .max(STOCK_QUANTITY_MAX, { message: 'quantity_invalid' })
    .refine((value) => value !== 0, { message: 'quantity_zero' }),
  reason: z
    .string({ message: 'reason_too_short' })
    .trim()
    .min(3, { message: 'reason_too_short' })
    .max(200, { message: 'reason_too_long' }),
});
export type AdjustmentInput = z.input<typeof adjustmentSchema>;
export type Adjustment = z.output<typeof adjustmentSchema>;

export interface StockMovementRow {
  id: string;
  type: StockMovementType;
  /** Signed: positive adds to physical quantity, negative removes. */
  quantity: number;
  reason: string;
  referenceType: string | null;
  referenceId: string | null;
  createdBy: { id: string; email: string };
  createdAt: string;
}

export interface VariantStock {
  variantId: string;
  sku: string;
  physical: number;
  reserved: number;
  /** Physical minus reserved, from the server. */
  available: number;
  /** Newest first. */
  movements: Page<StockMovementRow>;
}

// ---------------------------------------------------------------------------
// Low stock (specs/011-daily-dashboard contracts/shared.md, data-model.md
// § Low-stock variant)
// ---------------------------------------------------------------------------

export const lowStockQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type LowStockQueryInput = z.input<typeof lowStockQuerySchema>;
export type LowStockQuery = z.output<typeof lowStockQuerySchema>;

/**
 * A variant for sale whose available quantity is at or below the store's
 * low-stock threshold, the storefront's "only N left" rule. Every number
 * comes from the server.
 */
export interface LowStockRow {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  size: string | null;
  color: string | null;
  physical: number;
  reserved: number;
  /** Physical minus reserved. */
  available: number;
}
