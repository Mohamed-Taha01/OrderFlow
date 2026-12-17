import { canDeleteVariant, checkVariantChange, type VariantHistory } from './variant-rules';

const none: VariantHistory = { stockMovements: 0, reservations: 0, orderItems: 0 };
const moved: VariantHistory = { ...none, stockMovements: 1 };
const current = { size: 'M', color: 'Black' };

describe('checkVariantChange', () => {
  it('freezes size and color once the variant has history', () => {
    expect(checkVariantChange(current, { size: 'L' }, moved)).toBe('variant_frozen');
    expect(checkVariantChange(current, { color: 'black' }, moved)).toBe('variant_frozen');
    expect(checkVariantChange(current, { color: null }, moved)).toBe('variant_frozen');
  });

  it('allows the same size and color, and any change without history', () => {
    expect(checkVariantChange(current, { size: 'M', color: 'Black' }, moved)).toBeNull();
    expect(checkVariantChange(current, { size: 'L', color: 'White' }, none)).toBeNull();
  });

  it('leaves price and SKU changes alone', () => {
    expect(checkVariantChange(current, {}, moved)).toBeNull();
  });
});

describe('canDeleteVariant', () => {
  it.each([
    ['a stock movement', { ...none, stockMovements: 2 }],
    ['a reservation', { ...none, reservations: 1 }],
    ['an order line', { ...none, orderItems: 1 }],
  ])('refuses a variant with %s', (_why, history) => {
    expect(canDeleteVariant(history)).toBe(false);
  });

  it('allows a variant nothing refers to', () => {
    expect(canDeleteVariant(none)).toBe(true);
  });
});
