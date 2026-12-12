import { z } from 'zod';

const EGYPTIAN_MOBILE = /^\+20(10|11|12|15)\d{8}$/;

/**
 * Pilot phone rule from the execution plan, section 11.1.
 * Accepts the forms staff and customers actually type, and returns E.164.
 */
export function normalizeEgyptianPhone(input: string): string | null {
  const compact = input.trim().replace(/[\s-]/g, '');
  let candidate = compact;

  if (candidate.startsWith('00')) {
    candidate = `+${candidate.slice(2)}`;
  }

  if (/^01\d{9}$/.test(candidate)) {
    candidate = `+20${candidate.slice(1)}`;
  } else if (/^20(10|11|12|15)\d{8}$/.test(candidate)) {
    candidate = `+${candidate}`;
  }

  return EGYPTIAN_MOBILE.test(candidate) ? candidate : null;
}

export const egyptianPhoneSchema = z.string().transform((value, ctx) => {
  const normalized = normalizeEgyptianPhone(value);
  if (!normalized) {
    ctx.addIssue({ code: 'custom', message: 'invalid_phone' });
    return z.NEVER;
  }
  return normalized;
});
