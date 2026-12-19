import { z } from 'zod';

const EGYPTIAN_MOBILE = /^\+20(10|11|12|15)\d{8}$/;

/**
 * Arabic phone keyboards type Arabic-Indic (٠–٩) or Eastern Arabic-Indic
 * (۰–۹) digits by default (specs/005-storefront-checkout research.md R10).
 */
function toAsciiDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Pilot phone rule from the execution plan, section 11.1.
 * Accepts the forms staff and customers actually type, and returns E.164.
 */
export function normalizeEgyptianPhone(input: string): string | null {
  const compact = toAsciiDigits(input).trim().replace(/[\s-]/g, '');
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

/**
 * A `+20` phone for the customer's tracking page: the country code, the first
 * two national digits, and the last three (specs/010-shipping-tracking
 * research.md R13). Anything else is fully masked.
 */
export function maskPhone(phone: string): string {
  if (!EGYPTIAN_MOBILE.test(phone)) return '•••';
  return `+20 ${phone.slice(3, 5)}•• ••• ${phone.slice(-3)}`;
}
