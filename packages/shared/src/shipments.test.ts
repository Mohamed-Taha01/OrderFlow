import { describe, expect, it } from 'vitest';
import { agreementNeeded, handOverSchema, shipmentStatusActions, shipmentStatusUpdateSchema } from './shipments';

/** specs/010-shipping-tracking contracts/shared.md § shipments.ts. */

const LINE = '0b1e9c1a-6a52-4a52-9d1a-3c1f2b6e7a10';
const OTHER = '9a7f3e2d-1c4b-4d5e-8f60-7182a3b4c5d6';

const valid = {
  courier: '  بوسطة ',
  trackingNumber: ' ',
  lines: [{ orderItemId: LINE.toUpperCase(), quantity: 2 }],
};

describe('handOverSchema', () => {
  it('trims the courier, drops a blank tracking number and note, and lowers ids', () => {
    expect(handOverSchema.parse(valid)).toEqual({
      courier: 'بوسطة',
      trackingNumber: null,
      lines: [{ orderItemId: LINE, quantity: 2 }],
      customerAgreementNote: null,
    });
  });

  it.each([
    ['courier', { ...valid, courier: '   ' }, 'required'],
    ['courier', { ...valid, courier: 'x'.repeat(81) }, 'too_long'],
    ['trackingNumber', { ...valid, trackingNumber: 'x'.repeat(81) }, 'too_long'],
    ['lines', { ...valid, lines: [] }, 'invalid'],
    ['lines', { ...valid, lines: [{ orderItemId: LINE, quantity: 0 }] }, 'invalid'],
    ['lines', { ...valid, lines: [{ orderItemId: 'nope', quantity: 1 }] }, 'invalid_id'],
    ['customerAgreementNote', { ...valid, customerAgreementNote: 'x'.repeat(301) }, 'too_long'],
  ])('refuses a bad %s', (field, input, message) => {
    const result = handOverSchema.safeParse(input);
    expect(result.success).toBe(false);
    const issue = result.error?.issues[0];
    expect(issue?.path[0]).toBe(field);
    expect(issue?.message).toBe(message);
  });

  it('keeps a note when one is sent', () => {
    expect(handOverSchema.parse({ ...valid, customerAgreementNote: ' العميل وافق ' }).customerAgreementNote).toBe(
      'العميل وافق',
    );
  });
});

describe('shipmentStatusUpdateSchema', () => {
  it('accepts Delivered and Failed only', () => {
    expect(shipmentStatusUpdateSchema.parse({ status: 'Delivered' })).toEqual({ status: 'Delivered' });
    expect(shipmentStatusUpdateSchema.safeParse({ status: 'HandedOver' }).success).toBe(false);
  });
});

describe('agreementNeeded', () => {
  const lines = [
    { orderItemId: LINE, lineStatus: 'Open' as const },
    { orderItemId: OTHER, lineStatus: 'Held' as const },
  ];

  it('is needed while an open or held line stays behind', () => {
    expect(agreementNeeded(lines, new Set([LINE]))).toBe(true);
  });

  it('is not needed when every remaining line leaves', () => {
    expect(agreementNeeded(lines, new Set([LINE, OTHER]))).toBe(false);
  });

  it('ignores cancelled and shipped lines', () => {
    const rest = [
      { orderItemId: LINE, lineStatus: 'Open' as const },
      { orderItemId: OTHER, lineStatus: 'Cancelled' as const },
      { orderItemId: 'c', lineStatus: 'Shipped' as const },
    ];
    expect(agreementNeeded(rest, new Set([LINE]))).toBe(false);
  });
});

describe('shipmentStatusActions', () => {
  it('follows §6.3', () => {
    expect(shipmentStatusActions('HandedOver')).toEqual(['Delivered', 'Failed']);
    expect(shipmentStatusActions('Failed')).toEqual(['Delivered']);
    expect(shipmentStatusActions('Delivered')).toEqual([]);
  });
});
