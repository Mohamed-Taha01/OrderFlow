import { describe, expect, it } from 'vitest';
import { trackingLookupSchema } from './tracking';

/** specs/010-shipping-tracking contracts/shared.md § tracking.ts. */

describe('trackingLookupSchema', () => {
  it('upper-cases the number and removes its spaces', () => {
    expect(trackingLookupSchema.parse({ orderNumber: ' runx-2612 -0042 ', phone: ' 01012345678 ' })).toEqual({
      orderNumber: 'RUNX-2612-0042',
      phone: '01012345678',
    });
  });

  it('accepts any phone shape: the API normalises it', () => {
    expect(trackingLookupSchema.safeParse({ orderNumber: 'A', phone: 'not a phone' }).success).toBe(true);
  });

  it.each([
    [{ orderNumber: ' ', phone: '010' }, 'orderNumber', 'required'],
    [{ orderNumber: 'A', phone: '' }, 'phone', 'required'],
    [{ orderNumber: 'A'.repeat(41), phone: '010' }, 'orderNumber', 'too_long'],
    [{ orderNumber: 'A', phone: '1'.repeat(41) }, 'phone', 'too_long'],
  ])('refuses %o', (input, field, message) => {
    const result = trackingLookupSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(field);
    expect(result.error?.issues[0]?.message).toBe(message);
  });
});
