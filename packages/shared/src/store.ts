import { z } from 'zod';
import { moneySchema } from './catalog';

/**
 * Store creation rules shared by the API and the form (contracts/shared.md
 * § Store; data-model.md `stores.slug`, `stores.store_code`, `stores.name`).
 * The database keeps the same rules as CHECK constraints.
 */

/** Words the platform uses itself (research.md R8). Mirrored by `stores_slug_reserved_check`. */
export const RESERVED_SLUGS = [
  'www',
  'api',
  'admin',
  'app',
  's',
  'static',
  'assets',
  'mail',
] as const;

const SLUG_PATTERN = /^[a-z0-9](-?[a-z0-9])*$/;

export const slugSchema = z
  .string()
  .trim()
  .min(3, { message: 'slug_too_short' })
  .max(40, { message: 'slug_too_long' })
  .regex(SLUG_PATTERN, { message: 'slug_invalid' })
  .refine((slug) => !(RESERVED_SLUGS as readonly string[]).includes(slug), {
    message: 'slug_reserved',
  });

/** Four letters, uppercased as typed. Never changes after the store is created. */
export const storeCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{4}$/, { message: 'store_code_invalid' });

export const storeNameSchema = z
  .string()
  .trim()
  .min(1, { message: 'required' })
  .max(80, { message: 'store_name_too_long' });

export const createStoreSchema = z.object({
  name: storeNameSchema,
  slug: slugSchema,
  storeCode: storeCodeSchema,
});

export type CreateStoreInput = z.infer<typeof createStoreSchema>;

/** What `GET /api/public/stores/:slug` returns: identity only, nothing private. */
export interface PublicStore {
  name: string;
  slug: string;
  logoUrl: string | null;
  primaryColor: string | null;
  defaultLanguage: 'ar' | 'en';
}

// ---------------------------------------------------------------------------
// Store settings (specs/011-daily-dashboard contracts/shared.md,
// data-model.md § Store settings)
// ---------------------------------------------------------------------------

/** Mirrored by `stores_low_stock_threshold_max_check`. */
export const LOW_STOCK_THRESHOLD_MAX = 1000;

const thresholdInvalid = { message: 'threshold_invalid' } as const;

/**
 * A change to the settings `settings.manage` covers this week: any non-empty
 * subset. The fee follows the price rule; the threshold is a JSON whole
 * number with no coercion. Unknown keys (a store id, a slug) are stripped.
 */
export const storeSettingsUpdateSchema = z
  .object({
    shippingFee: moneySchema.optional(),
    lowStockThreshold: z
      .number(thresholdInvalid)
      .int(thresholdInvalid)
      .min(0, thresholdInvalid)
      .max(LOW_STOCK_THRESHOLD_MAX, thresholdInvalid)
      .optional(),
    requireDifferentReviewer: z.boolean({ message: 'invalid' }).optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'no_change',
    path: ['_'],
  });
export type StoreSettingsUpdateInput = z.input<typeof storeSettingsUpdateSchema>;
export type StoreSettingsUpdate = z.output<typeof storeSettingsUpdateSchema>;

/** `GET` and `PATCH /api/admin/settings`. The fee has two decimals. */
export interface StoreSettings {
  shippingFee: string;
  lowStockThreshold: number;
  requireDifferentReviewer: boolean;
}
