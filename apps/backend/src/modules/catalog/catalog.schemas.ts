import { IMAGE_RULES, productStatusSchema, variantOptionSchema } from '@orderflow/shared';
import { z } from 'zod';

/** `GET /api/admin/products` query (research.md R13). Used only by the API. */
export const productListQuerySchema = z.object({
  q: z.string().trim().max(100).optional().transform((q) => q || undefined),
  categoryId: z.uuid().optional(),
  status: productStatusSchema.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ProductListQuery = z.output<typeof productListQuerySchema>;

/** `GET /api/admin/variants` query: the receipt form's picker. */
export const variantSearchQuerySchema = z.object({
  q: z.string().trim().max(100).optional().transform((q) => q ?? ''),
  /** Only published variants of published products: what an order line may use (specs/006-admin-orders R7). */
  forSale: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});
export type VariantSearchQuery = z.output<typeof variantSearchQuerySchema>;

export const PAGE_SIZE = 20;

/** The `color` field next to an uploaded photo, and `PATCH /api/admin/images/:id`: a product color, or none for a general photo. */
export const imageColorSchema = z.object({
  color: variantOptionSchema.optional().transform((color) => color ?? null),
});
export type ImageColor = z.output<typeof imageColorSchema>;

/** `PUT /api/admin/products/:id/images/order`: every photo of the product, once, in the new order. */
export const imageOrderSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(IMAGE_RULES.maxPerProduct),
});
export type ImageOrder = z.output<typeof imageOrderSchema>;
