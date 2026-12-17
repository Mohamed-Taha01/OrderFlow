import { z } from 'zod';
import { governorateSchema } from './governorates';
import { egyptianPhoneSchema } from './phone';
import type { StorefrontStock } from './storefront';

/**
 * The cart and guest checkout contract (specs/005-storefront-checkout,
 * contracts/shared.md). The browser validates early; the API decides.
 * Messages are codes the storefront translates.
 */

export const CART_MAX_LINES = 20;
export const LINE_MAX_QUANTITY = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `value` looks like an id the API accepts. */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

const idSchema = z
  .string({ message: 'invalid_id' })
  .regex(UUID, { message: 'invalid_id' })
  .transform((id) => id.toLowerCase());

/** An amount the customer saw, as the API sent it: two decimals. Compared, never stored. */
const expectedMoneySchema = z
  .string({ message: 'money_invalid' })
  .regex(/^\d{1,10}\.\d{2}$/, { message: 'money_invalid' });

/** Trimmed; empty is `required`; then the length limits. */
function requiredText(min: number, max: number) {
  return z
    .string({ message: 'required' })
    .trim()
    .min(1, { message: 'required' })
    .min(min, { message: 'too_short' })
    .max(max, { message: 'too_long' });
}

/** Trimmed; empty or absent is `null`. */
function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max, { message: 'too_long' })
    .nullish()
    .transform((value) => (value ? value : null));
}

// ---------------------------------------------------------------------------
// Cart
// ---------------------------------------------------------------------------

export const cartLineSchema = z.object({
  variantId: idSchema,
  quantity: z
    .number({ message: 'invalid_quantity' })
    .int({ message: 'invalid_quantity' })
    .min(1, { message: 'invalid_quantity' })
    .max(LINE_MAX_QUANTITY, { message: 'invalid_quantity' }),
});

function linesSchema<T extends z.ZodType<{ variantId: string }>>(line: T) {
  return z
    .array(line, { message: 'required' })
    .min(1, { message: 'required' })
    .max(CART_MAX_LINES, { message: 'too_many_lines' })
    .superRefine((lines, ctx) => {
      const seen = new Set<string>();
      lines.forEach((entry, index) => {
        if (seen.has(entry.variantId)) {
          ctx.addIssue({ code: 'custom', message: 'duplicate_line', path: [index, 'variantId'] });
        }
        seen.add(entry.variantId);
      });
    });
}

export const cartQuoteRequestSchema = z.object({
  lines: linesSchema(cartLineSchema),
});
export type CartQuoteRequest = z.output<typeof cartQuoteRequestSchema>;

// ---------------------------------------------------------------------------
// Checkout (data-model.md § Validation)
// ---------------------------------------------------------------------------

export const checkoutCustomerSchema = z.object({
  fullName: requiredText(2, 100),
  phone: z.string({ message: 'required' }).trim().min(1, { message: 'required' }).pipe(egyptianPhoneSchema),
  governorate: governorateSchema,
  area: requiredText(1, 200),
  street: requiredText(1, 200),
  landmark: optionalText(200),
});
export type CheckoutCustomerInput = z.input<typeof checkoutCustomerSchema>;
export type CheckoutCustomer = z.output<typeof checkoutCustomerSchema>;

export const checkoutLineSchema = cartLineSchema.extend({ unitPrice: expectedMoneySchema });

export const checkoutSchema = z.object({
  checkoutKey: idSchema,
  lines: linesSchema(checkoutLineSchema),
  shippingFee: expectedMoneySchema,
  customer: checkoutCustomerSchema,
  notes: optionalText(500),
});
export type CheckoutInput = z.input<typeof checkoutSchema>;
export type Checkout = z.output<typeof checkoutSchema>;

// ---------------------------------------------------------------------------
// Answers (contracts/http-api.md)
// ---------------------------------------------------------------------------

export type CartLineProblem = 'unavailable' | 'sold_out' | 'not_enough';

export interface CartQuoteLine {
  variantId: string;
  productId: string | null;
  name: string | null;
  size: string | null;
  color: string | null;
  imageUrl: string | null;
  quantity: number;
  unitPrice: string | null;
  lineTotal: string | null;
  stock: StorefrontStock | null;
  problem: CartLineProblem | null;
}

export interface CartQuote {
  lines: CartQuoteLine[];
  subtotal: string;
  shippingFee: string;
  total: string;
  ready: boolean;
}

export type CartChangeReason = CartLineProblem | 'price_changed' | 'fee_changed';

export interface CartChangedBody {
  code: 'cart_changed';
  message: string;
  reasons: CartChangeReason[];
  quote: CartQuote;
}

export interface OrderConfirmationLine {
  name: string;
  size: string | null;
  color: string | null;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
}

export interface OrderConfirmation {
  orderNumber: string;
  createdAt: string;
  lines: OrderConfirmationLine[];
  subtotal: string;
  shippingFee: string;
  total: string;
  paymentMethod: 'Cod';
}
