import { describe, expect, it } from 'vitest';
import { cartQuoteRequestSchema, checkoutSchema, type CheckoutInput } from './checkout';

const id = (n: number) => `7c1e4d2a-0000-4000-8000-${String(n).padStart(12, '0')}`;

function body(overrides: Partial<CheckoutInput> = {}, customer: Partial<CheckoutInput['customer']> = {}): CheckoutInput {
  return {
    checkoutKey: id(999),
    lines: [{ variantId: id(1), quantity: 2, unitPrice: '450.00' }],
    shippingFee: '50.00',
    notes: '',
    ...overrides,
    customer: {
      fullName: 'منى أحمد',
      phone: '01012345678',
      governorate: 'Cairo',
      area: 'مدينة نصر',
      street: '12 شارع مكرم عبيد',
      landmark: '',
      ...customer,
    },
  };
}

function firstMessage(input: unknown, path: string): string | undefined {
  const result = checkoutSchema.safeParse(input);
  if (result.success) return undefined;
  return result.error.issues.find((issue) => issue.path.join('.') === path)?.message;
}

describe('checkoutSchema', () => {
  it('accepts a complete body and normalizes it', () => {
    const parsed = checkoutSchema.parse(body({}, { fullName: '  منى أحمد  ', phone: '٠١٠١٢٣٤٥٦٧٨' }));
    expect(parsed.customer.fullName).toBe('منى أحمد');
    expect(parsed.customer.phone).toBe('+201012345678');
    expect(parsed.customer.landmark).toBeNull();
    expect(parsed.notes).toBeNull();
  });

  it.each([
    ['customer.fullName', { fullName: 'م' }, 'too_short'],
    ['customer.fullName', { fullName: 'م'.repeat(101) }, 'too_long'],
    ['customer.fullName', { fullName: '   ' }, 'required'],
    ['customer.area', { area: 'ا'.repeat(201) }, 'too_long'],
    ['customer.street', { street: '' }, 'required'],
    ['customer.landmark', { landmark: 'ا'.repeat(201) }, 'too_long'],
    ['customer.phone', { phone: '0101234' }, 'invalid_phone'],
    ['customer.phone', { phone: ' ' }, 'required'],
    ['customer.governorate', { governorate: 'القاهرة' }, 'invalid_governorate'],
  ] as const)('refuses %s with %s', (path, customer, message) => {
    expect(firstMessage(body({}, customer), path)).toBe(message);
  });

  it('accepts the limits at their edge', () => {
    const edge = body({ notes: 'ن'.repeat(500) }, {
      fullName: 'مم',
      area: 'ا',
      street: 'ش'.repeat(200),
      landmark: 'ع'.repeat(200),
    });
    expect(checkoutSchema.safeParse(edge).success).toBe(true);
    expect(firstMessage(body({ notes: 'ن'.repeat(501) }), 'notes')).toBe('too_long');
  });

  it('refuses no lines, 21 lines, a duplicate, and a bad quantity', () => {
    expect(firstMessage(body({ lines: [] }), 'lines')).toBe('required');
    const many = Array.from({ length: 21 }, (_, i) => ({ variantId: id(i + 1), quantity: 1, unitPrice: '1.00' }));
    expect(firstMessage(body({ lines: many }), 'lines')).toBe('too_many_lines');
    const twice = [
      { variantId: id(1), quantity: 1, unitPrice: '1.00' },
      { variantId: id(1), quantity: 2, unitPrice: '1.00' },
    ];
    expect(firstMessage(body({ lines: twice }), 'lines.1.variantId')).toBe('duplicate_line');
    for (const quantity of [0, 11, 1.5]) {
      expect(firstMessage(body({ lines: [{ variantId: id(1), quantity, unitPrice: '1.00' }] }), 'lines.0.quantity')).toBe(
        'invalid_quantity',
      );
    }
  });

  it('refuses an expected price without two decimals', () => {
    expect(firstMessage(body({ lines: [{ variantId: id(1), quantity: 1, unitPrice: '450' }] }), 'lines.0.unitPrice')).toBe(
      'money_invalid',
    );
  });

  it('strips keys the customer may not set', () => {
    const parsed = checkoutSchema.parse({ ...body(), total: '1.00', status: 'Ready', source: 'WhatsApp', storeId: id(5) });
    expect(parsed).not.toHaveProperty('total');
    expect(parsed).not.toHaveProperty('status');
    expect(parsed).not.toHaveProperty('source');
    expect(parsed).not.toHaveProperty('storeId');
  });
});

describe('cartQuoteRequestSchema', () => {
  it('accepts up to 20 distinct lines and lowercases ids', () => {
    const parsed = cartQuoteRequestSchema.parse({ lines: [{ variantId: id(1).toUpperCase(), quantity: 10 }] });
    expect(parsed.lines[0].variantId).toBe(id(1));
  });

  it('refuses an id that is not a uuid', () => {
    expect(cartQuoteRequestSchema.safeParse({ lines: [{ variantId: 'abc', quantity: 1 }] }).success).toBe(false);
  });
});
