import { describe, expect, it } from 'vitest';
import { readyListQuerySchema, recordPickSchema } from './fulfillment';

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
