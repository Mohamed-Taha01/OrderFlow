import { z } from 'zod';
import { moneySchema } from './catalog';
import { normalizeEgyptianPhone } from './phone';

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

/**
 * What `GET /api/public/stores/:slug` returns: identity only, nothing private.
 * The contact details are meant for customers (specs/012-release-candidate
 * contracts/http-api.md § StoresPublicController); unset ones are null.
 */
export interface PublicStore {
  name: string;
  slug: string;
  logoUrl: string | null;
  primaryColor: string | null;
  defaultLanguage: 'ar' | 'en';
  description: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  contactAddress: string | null;
}

// ---------------------------------------------------------------------------
// Store settings (specs/011-daily-dashboard contracts/shared.md,
// data-model.md § Store settings)
// ---------------------------------------------------------------------------

/** Mirrored by `stores_low_stock_threshold_max_check`. */
export const LOW_STOCK_THRESHOLD_MAX = 1000;

const thresholdInvalid = { message: 'threshold_invalid' } as const;

// ---------------------------------------------------------------------------
// Store identity (specs/012-release-candidate contracts/shared.md, research.md
// R5, R6). Each limit is mirrored by a CHECK in the store_identity migration.
// ---------------------------------------------------------------------------

/** Mirrored by `stores_description_length_check`. */
export const STORE_DESCRIPTION_MAX = 500;
/** Mirrored by `stores_contact_address_length_check`. */
export const STORE_ADDRESS_MAX = 200;
/** Mirrored by `stores_contact_email_check`. */
export const STORE_EMAIL_MAX = 254;

/** `#rrggbb`, lowercased. Mirrored by `stores_primary_color_check`. */
export const brandColorSchema = z
  .string({ message: 'color_invalid' })
  .trim()
  .regex(/^#[0-9a-f]{6}$/i, { message: 'color_invalid' })
  .transform((color) => color.toLowerCase());

/** Empty or whitespace becomes null (cleared); otherwise trimmed and at most `max`. */
const optionalText = (max: number, message: string) =>
  z
    .string({ message: 'invalid' })
    .nullable()
    .transform((value, ctx) => {
      const text = value?.trim() ?? '';
      if (text === '') return null;
      if (text.length > max) {
        ctx.addIssue({ code: 'custom', message });
        return z.NEVER;
      }
      return text;
    });

const emailFormat = z.email();

/** Lowercased; empty clears it. */
const contactEmailSchema = z
  .string({ message: 'email_invalid' })
  .nullable()
  .transform((value, ctx) => {
    const email = value?.trim().toLowerCase() ?? '';
    if (email === '') return null;
    if (email.length > STORE_EMAIL_MAX || !emailFormat.safeParse(email).success) {
      ctx.addIssue({ code: 'custom', message: 'email_invalid' });
      return z.NEVER;
    }
    return email;
  });

/**
 * The shared `+20` rule, stored in E.164. The form requires it; the API takes
 * a save that leaves it out, but never a null or empty one, so a saved phone
 * cannot be cleared (spec FR-002, research.md R6).
 */
const contactPhoneSchema = z
  .string({ message: 'invalid_phone' })
  .nullable()
  .transform((value, ctx) => {
    if (value === null || value.trim() === '') {
      ctx.addIssue({ code: 'custom', message: 'required' });
      return z.NEVER;
    }
    const phone = normalizeEgyptianPhone(value);
    if (!phone) {
      ctx.addIssue({ code: 'custom', message: 'invalid_phone' });
      return z.NEVER;
    }
    return phone;
  });

/** The identity half of a settings change; the identity form uses it alone. */
export const storeIdentityUpdateFields = {
  name: storeNameSchema.optional(),
  primaryColor: brandColorSchema.nullable().optional(),
  defaultLanguage: z.enum(['ar', 'en'], { message: 'invalid' }).optional(),
  description: optionalText(STORE_DESCRIPTION_MAX, 'description_too_long').optional(),
  contactPhone: contactPhoneSchema.optional(),
  contactEmail: contactEmailSchema.optional(),
  contactAddress: optionalText(STORE_ADDRESS_MAX, 'address_too_long').optional(),
};

/** `https://wa.me/2010…`: the digits of the E.164 number, without `+`. */
export function whatsappLink(e164: string): string {
  return `https://wa.me/${e164.replace(/\D/g, '')}`;
}

/**
 * A change to what `settings.manage` covers: the store's identity (week 12)
 * and the three operating settings (week 11), any non-empty subset. The fee
 * follows the price rule; the threshold is a JSON whole number with no
 * coercion. Unknown keys (a store id, the slug, the store code, the logo,
 * which has its own route) are stripped.
 */
export const storeSettingsUpdateSchema = z
  .object({
    ...storeIdentityUpdateFields,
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

/**
 * `GET` and `PATCH /api/admin/settings`: identity, what is fixed at creation
 * (read-only), and the operating settings. The fee has two decimals.
 */
export interface StoreSettings {
  name: string;
  logoUrl: string | null;
  primaryColor: string | null;
  defaultLanguage: 'ar' | 'en';
  description: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  contactAddress: string | null;
  slug: string;
  storeCode: string;
  currency: string;
  timezone: string;
  shippingFee: string;
  lowStockThreshold: number;
  requireDifferentReviewer: boolean;
}

/** `PUT /api/admin/settings/logo`: the new logo's public address. */
export interface StoreLogo {
  logoUrl: string;
}
