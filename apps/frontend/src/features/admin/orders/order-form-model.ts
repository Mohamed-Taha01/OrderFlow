import {
  createManualOrderSchema,
  editOrderSchema,
  missingFields,
  type MissingField,
  type OrderDetail,
  orderQuoteRequestSchema,
  type OrderQuoteRequestInput,
} from '@orderflow/shared';
import { z } from 'zod';

/**
 * The order form's values and rules (specs/006-admin-orders US3–US5). The
 * schema is the shared one the API applies, so the form refuses what the
 * API would refuse; the store still decides prices, totals, and status.
 */
export const orderFormSchema = z.object({
  source: createManualOrderSchema.shape.source,
  customer: editOrderSchema.shape.customer,
  notes: editOrderSchema.shape.notes,
  lines: editOrderSchema.shape.lines,
});
/** Editing keeps the source the order was made with. */
export const editFormSchema = orderFormSchema.extend({
  source: z.string().optional(),
});

export type OrderFormInput = z.input<typeof orderFormSchema>;
export type OrderFormOutput = z.output<typeof orderFormSchema>;

/** What a line shows beside its fields: the snapshot, or the picked variant. */
export interface LineDisplay {
  productName: string;
  sku: string;
  size: string | null;
  color: string | null;
  /** The price saved on the order, for a line that keeps its snapshot. */
  savedUnitPrice?: string;
  forSale?: boolean;
}

export const emptyForm: OrderFormInput = {
  source: '' as never,
  customer: {
    fullName: '',
    phone: '',
    governorate: '',
    area: '',
    street: '',
    landmark: '',
  },
  notes: '',
  lines: [],
};

/** The form for an order being edited: its open lines, its manual prices with their reasons. */
export function formOf(order: OrderDetail): OrderFormInput {
  const { customer } = order;
  return {
    source: order.source as never,
    customer: {
      fullName: customer.fullName ?? '',
      phone: customer.phone ?? '',
      governorate: customer.governorate ?? '',
      area: customer.area ?? '',
      street: customer.street ?? '',
      landmark: customer.landmark ?? '',
    },
    notes: order.notes ?? '',
    lines: order.lines
      .filter((line) => line.lineStatus === 'Open')
      .map((line) => ({
        id: line.id,
        variantId: line.variantId,
        quantity: line.quantity,
        unitPrice: line.priceReason === null ? null : line.unitPrice,
        priceReason: line.priceReason,
      })),
  };
}

export function displaysOf(order: OrderDetail): Map<string, LineDisplay> {
  return new Map(
    order.lines.map((line) => [
      line.id,
      {
        productName: line.productName,
        sku: line.sku,
        size: line.size,
        color: line.color,
        savedUnitPrice: line.unitPrice,
        forSale: line.forSale,
      },
    ]),
  );
}

/** What is still missing, as the store will decide it (research.md R3). */
export function missingOf(values: OrderFormInput): MissingField[] {
  const customer = values.customer ?? {};
  return missingFields({
    customer: {
      fullName: customer.fullName,
      phone: customer.phone,
      governorate: customer.governorate,
      area: customer.area,
      street: customer.street,
    },
    activeLineCount: values.lines?.length ?? 0,
  });
}

/** The lines as the totals preview takes them, or null while one is not valid yet. */
export function quoteBodyOf(
  values: OrderFormInput,
): OrderQuoteRequestInput | null {
  const lines = (values.lines ?? []).map((line) => ({
    variantId: line.variantId,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    priceReason: line.priceReason,
  }));
  if (lines.length === 0) return null;
  return orderQuoteRequestSchema.safeParse({ lines }).success
    ? { lines }
    : null;
}
