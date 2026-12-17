import { z } from 'zod';

/**
 * The customer storefront's contract (specs/004-storefront,
 * contracts/shared.md). The API decides every value here; the browser only
 * renders it.
 */

export const STOREFRONT_PAGE_SIZE = 24;
export const STOREFRONT_SEARCH_MAX = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The grid's address and the API's query. Lenient on purpose: a value a
 * customer edited by hand falls back to its default instead of failing, so a
 * shared link always opens a page (contracts/http-api.md).
 */
export const storefrontQuerySchema = z.object({
  page: z.coerce.number().int().min(1).catch(1).default(1),
  category: z
    .string()
    .regex(UUID)
    .transform((id) => id.toLowerCase())
    .optional()
    .catch(undefined),
  q: z
    .string()
    .transform((q) => q.trim().slice(0, STOREFRONT_SEARCH_MAX).trim())
    .transform((q) => (q === '' ? undefined : q))
    .optional()
    .catch(undefined),
});

export type StorefrontQuery = z.output<typeof storefrontQuerySchema>;

export interface StorefrontCategory {
  id: string;
  name: string;
}

/** Stock as the customer may see it: the exact number only at or below the low-stock threshold. */
export type StorefrontStock =
  | { state: 'in_stock' }
  | { state: 'low'; left: number }
  | { state: 'sold_out' };

export interface StorefrontProductCard {
  id: string;
  name: string;
  imageUrl: string | null;
  /** The lowest for-sale variant price, two decimals. */
  price: string;
  /** For-sale variants have more than one price: show it as a starting price. */
  priceFrom: boolean;
  soldOut: boolean;
}

export interface StorefrontVariant {
  id: string;
  size: string | null;
  color: string | null;
  price: string;
  stock: StorefrontStock;
}

export interface StorefrontImage {
  id: string;
  url: string;
  /** Spelled like the variants' color, or null for a general photo. */
  color: string | null;
}

export interface StorefrontProduct {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  sizes: string[];
  colors: string[];
  variants: StorefrontVariant[];
  images: StorefrontImage[];
  soldOut: boolean;
}
