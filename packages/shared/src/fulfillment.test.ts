import { describe, expect, it } from 'vitest';
import {
  adjustHeldLineSchema,
  cancelHeldLineSchema,
  partialShipmentSchema,
  readyListQuerySchema,
  recordPickSchema,
} from './fulfillment';

/** specs/008-ready-list-picking data-model.md § Validation. */

const issue = (input: unknown) => {
  const result = recordPickSchema.safeParse(input);
  return result.success ? null : result.error.issues.map((i) => `${i.path.join('.')}:${i.message}`);
};

describe('recordPickSchema', () => {
  it('accepts zero to 999 whole pieces', () => {
    expect(recordPickSchema.parse({ pickedQuantity: 0 })).toEqual({ pickedQuantity: 0, reason: null });
    expect(recordPickSchema.parse({ pickedQuantity: 999, reason: 'x' }).pickedQuantity).toBe(999);
  });

  it('refuses a negative, fractional, too large, or missing quantity', () => {
    expect(issue({ pickedQuantity: -1 })).toEqual(['pickedQuantity:invalid']);
    expect(issue({ pickedQuantity: 1.5 })).toEqual(['pickedQuantity:invalid']);
    expect(issue({ pickedQuantity: 1000 })).toEqual(['pickedQuantity:invalid']);
    expect(issue({})).toEqual(['pickedQuantity:invalid']);
  });

  it('trims the reason, turns blank into null, and caps it at 200', () => {
    expect(recordPickSchema.parse({ pickedQuantity: 1, reason: '  رف ناقص  ' }).reason).toBe('رف ناقص');
    expect(recordPickSchema.parse({ pickedQuantity: 1, reason: '   ' }).reason).toBeNull();
    expect(issue({ pickedQuantity: 1, reason: 'x'.repeat(201) })).toEqual(['reason:too_long']);
  });
});

describe('readyListQuerySchema', () => {
  it('defaults to the first page', () => {
    expect(readyListQuerySchema.parse({})).toEqual({ page: 1 });
    expect(readyListQuerySchema.parse({ page: '3' })).toEqual({ page: 3 });
  });
});

/** specs/009-fulfillment-close data-model.md § Validation. */
const issues = (schema: { safeParse: (input: unknown) => { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } } }, input: unknown) => {
  const result = schema.safeParse(input);
  return result.success ? null : (result.error?.issues ?? []).map((i) => `${i.path.join('.')}:${i.message}`);
};

describe('adjustHeldLineSchema', () => {
  it('takes a signed whole quantity and a trimmed reason', () => {
    expect(adjustHeldLineSchema.parse({ quantity: -2, reason: '  عدّ الرف  ' })).toEqual({ quantity: -2, reason: 'عدّ الرف' });
    expect(adjustHeldLineSchema.parse({ quantity: 100_000, reason: 'x' }).quantity).toBe(100_000);
  });

  it('refuses zero, a fraction, or beyond 100,000 either way', () => {
    for (const quantity of [0, 1.5, 100_001, -100_001]) {
      expect(issues(adjustHeldLineSchema, { quantity, reason: 'x' })).toEqual(['quantity:invalid']);
    }
  });

  it('requires a reason of at most 200 characters', () => {
    expect(issues(adjustHeldLineSchema, { quantity: 1, reason: '   ' })).toContain('reason:required');
    expect(issues(adjustHeldLineSchema, { quantity: 1, reason: 'x'.repeat(201) })).toEqual(['reason:too_long']);
  });
});

describe('partialShipmentSchema', () => {
  it('requires a trimmed note of at most 200 characters', () => {
    expect(partialShipmentSchema.parse({ note: ' وافق ' })).toEqual({ note: 'وافق' });
    expect(issues(partialShipmentSchema, {})).toContain('note:required');
    expect(issues(partialShipmentSchema, { note: 'x'.repeat(201) })).toEqual(['note:too_long']);
  });
});

describe('cancelHeldLineSchema', () => {
  it('requires a reason; the disposition and its note are optional', () => {
    expect(cancelHeldLineSchema.parse({ reason: 'خلص' })).toEqual({ reason: 'خلص', disposition: null, dispositionNote: null });
    expect(cancelHeldLineSchema.parse({ reason: 'x', disposition: 'Kept', dispositionNote: ' ok ' })).toEqual({
      reason: 'x',
      disposition: 'Kept',
      dispositionNote: 'ok',
    });
    expect(issues(cancelHeldLineSchema, { reason: '' })).toContain('reason:required');
  });

  it('refuses an unknown disposition', () => {
    expect(issues(cancelHeldLineSchema, { reason: 'x', disposition: 'Lost' })).toEqual(['disposition:invalid_disposition']);
  });
});
