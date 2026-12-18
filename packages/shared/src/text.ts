import { z } from 'zod';

/**
 * Field helpers shared by the checkout and the admin order schemas
 * (specs/006-admin-orders contracts/shared.md). Internal: not exported from
 * the package index. Messages are codes each app translates.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `value` looks like an id the API accepts. */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

export const idSchema = z
  .string({ message: 'invalid_id' })
  .regex(UUID, { message: 'invalid_id' })
  .transform((id) => id.toLowerCase());

/** Trimmed; empty is `required`; then the length limits. */
export function requiredText(min: number, max: number) {
  return z
    .string({ message: 'required' })
    .trim()
    .min(1, { message: 'required' })
    .min(min, { message: 'too_short' })
    .max(max, { message: 'too_long' });
}

/** Trimmed; empty or absent is `null`. */
export function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max, { message: 'too_long' })
    .nullish()
    .transform((value) => (value ? value : null));
}

/**
 * A value that may be missing: absent, null, or only spaces is `null`;
 * anything else must pass `schema` (specs/006-admin-orders research.md R3).
 */
export function missingOr<T extends z.ZodType<unknown, string>>(schema: T) {
  return z
    .string()
    .nullish()
    .transform((value) => (value == null || value.trim() === '' ? null : value))
    .pipe(schema.nullable());
}
