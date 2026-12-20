# Shared Contract: Week 12 (`packages/shared`)

Research references: R5, R6, R8.

## `store.ts`

```ts
export const STORE_DESCRIPTION_MAX = 500
export const STORE_ADDRESS_MAX = 200

/** `#rrggbb`, lowercased. Mirrored by `stores_primary_color_check`. */
export const brandColorSchema // z.string → lowercased, message 'color_invalid'

/** Empty or whitespace → null; otherwise trimmed and at most `max`. */
const optionalText = (max: number, message: string) => …

export const storeIdentityUpdateFields = {
  name: storeNameSchema.optional(),
  primaryColor: brandColorSchema.nullable().optional(),
  defaultLanguage: z.enum(['ar', 'en']).optional(),
  description: optionalText(STORE_DESCRIPTION_MAX, 'description_too_long').optional(),
  contactPhone: egyptianPhoneSchema.optional(),          // null and '' refused ('required')
  contactEmail: <email ≤ 254, lowercased, '' → null>.optional(),
  contactAddress: optionalText(STORE_ADDRESS_MAX, 'address_too_long').optional(),
}

// storeSettingsUpdateSchema = z.object({ ...storeIdentityUpdateFields, ...week-11 fields })
//   .refine(any field present, 'no_change')

export interface StoreSettings {
  // identity
  name: string
  logoUrl: string | null
  primaryColor: string | null
  defaultLanguage: 'ar' | 'en'
  description: string | null
  contactPhone: string | null
  contactEmail: string | null
  contactAddress: string | null
  // read-only
  slug: string
  storeCode: string
  currency: string
  timezone: string
  // week 11
  shippingFee: string
  lowStockThreshold: number
  requireDifferentReviewer: boolean
}

export interface PublicStore {
  name: string
  slug: string
  logoUrl: string | null
  primaryColor: string | null
  defaultLanguage: 'ar' | 'en'
  description: string | null
  contactPhone: string | null
  contactEmail: string | null
  contactAddress: string | null
}

/** `https://wa.me/2010…`: digits of the E.164 number, without `+`. */
export function whatsappLink(e164: string): string
```

Tests in `store.test.ts`: each field's accepted and refused values; `01012345678` and
`+20 10 1234 5678` both give `+201012345678`; unknown keys stripped; an empty object refused;
`contactPhone: null` refused.

## `scrub.ts`

`SENSITIVE_KEY` gains `contactphone`, `contactemail`, `contactaddress`. Test: an event carrying
`{ contactPhone, contact_address, contactEmail }` comes out `[redacted]`.
