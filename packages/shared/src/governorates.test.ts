import { describe, expect, it } from 'vitest';
import { EGYPT_GOVERNORATES, governorateName, governorateSchema } from './governorates';

describe('governorates', () => {
  it('lists 27 unique keys, each named in Arabic and English', () => {
    expect(EGYPT_GOVERNORATES).toHaveLength(27);
    expect(new Set(EGYPT_GOVERNORATES.map((g) => g.key)).size).toBe(27);
    for (const g of EGYPT_GOVERNORATES) {
      expect(g.ar.trim()).not.toBe('');
      expect(g.en.trim()).not.toBe('');
    }
  });

  it('accepts a key and refuses an Arabic name or an unknown value', () => {
    expect(governorateSchema.parse('Cairo')).toBe('Cairo');
    expect(governorateSchema.safeParse('القاهرة').error?.issues[0].message).toBe('invalid_governorate');
    expect(governorateSchema.safeParse('Riyadh').success).toBe(false);
    expect(governorateSchema.safeParse('  ').error?.issues[0].message).toBe('required');
  });

  it('names a governorate in each locale', () => {
    expect(governorateName('Giza', 'ar')).toBe('الجيزة');
    expect(governorateName('Giza', 'en')).toBe('Giza');
    expect(governorateName('Nowhere', 'ar')).toBeNull();
  });
});
