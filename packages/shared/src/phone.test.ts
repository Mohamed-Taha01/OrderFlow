import { describe, expect, it } from 'vitest';
import { egyptianPhoneSchema, maskPhone, normalizeEgyptianPhone } from './phone';

describe('normalizeEgyptianPhone', () => {
  it.each([
    ['01012345678', '+201012345678'],
    ['01112345678', '+201112345678'],
    ['01212345678', '+201212345678'],
    ['01512345678', '+201512345678'],
    ['+20 10 1234 5678', '+201012345678'],
    ['010-1234-5678', '+201012345678'],
    ['00201012345678', '+201012345678'],
    ['201012345678', '+201012345678'],
    ['+201012345678', '+201012345678'],
    ['٠١٠١٢٣٤٥٦٧٨', '+201012345678'],
    ['۰۱۰۱۲۳۴۵۶۷۸', '+201012345678'],
    ['٠١٠ 1234 ٥٦٧٨', '+201012345678'],
    ['+٢٠ ١٠ ١٢٣٤ ٥٦٧٨', '+201012345678'],
  ])('normalizes %s', (input, expected) => {
    expect(normalizeEgyptianPhone(input)).toBe(expected);
  });

  it.each(['01312345678', '0101234567', '+201712345678', 'not-a-phone', ''])(
    'rejects %s',
    (input) => {
      expect(normalizeEgyptianPhone(input)).toBeNull();
    },
  );
});

describe('egyptianPhoneSchema', () => {
  it('returns the stored form', () => {
    expect(egyptianPhoneSchema.parse('010 1234 5678')).toBe('+201012345678');
  });

  it('fails with a stable error code', () => {
    const result = egyptianPhoneSchema.safeParse('123');
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('invalid_phone');
    }
  });
});

describe('maskPhone', () => {
  it('keeps the country code, two national digits, and the last three', () => {
    expect(maskPhone('+201012345678')).toBe('+20 10•• ••• 678');
  });

  it('masks anything that is not a +20 mobile fully', () => {
    expect(maskPhone('+441234567890')).toBe('•••');
  });
});
