import { describe, expect, it } from 'vitest';
import {
  cancelOrderSchema,
  contactAttemptSchema,
  depositInputSchema,
  orderActionSchema,
  setDepositSchema,
} from './orders';
import { CONTACT_RESULTS, DEPOSIT_DISPOSITIONS } from './status/values';

/** specs/007-order-confirmation contracts/shared.md § orders.ts. */

const at = '2026-12-19T10:00:00.000Z';

const issues = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  (result.error?.issues ?? []).map((issue) => `${issue.path.join('.')}:${issue.message}`);

describe('value lists', () => {
  it('holds the four contact results and three dispositions', () => {
    expect(CONTACT_RESULTS).toEqual(['Confirmed', 'Refused', 'NoAnswer', 'WrongNumber']);
    expect(DEPOSIT_DISPOSITIONS).toEqual(['ReturnedManually', 'Kept', 'MovedToNewOrder']);
  });
});

describe('contactAttemptSchema', () => {
  it.each(CONTACT_RESULTS)('accepts %s with an optional note', (result) => {
    expect(contactAttemptSchema.parse({ expectedUpdatedAt: at, result })).toEqual({
      expectedUpdatedAt: at,
      result,
      notes: null,
      deposit: null,
      disposition: null,
      dispositionNote: null,
    });
    expect(
      contactAttemptSchema.parse({ expectedUpdatedAt: at, result, notes: '  اتصلت  ' }).notes,
    ).toBe('اتصلت');
  });

  it('accepts Confirmed with a deposit, normalized', () => {
    const parsed = contactAttemptSchema.parse({
      expectedUpdatedAt: at,
      result: 'Confirmed',
      deposit: { amount: '200', channel: ' Vodafone Cash ', reference: '' },
    });
    expect(parsed.deposit).toEqual({ amount: '200.00', channel: 'Vodafone Cash', reference: null });
  });

  it('accepts Refused with a disposition', () => {
    const parsed = contactAttemptSchema.parse({
      expectedUpdatedAt: at,
      result: 'Refused',
      disposition: 'Kept',
      dispositionNote: 'اتفقنا',
    });
    expect(parsed).toMatchObject({ disposition: 'Kept', dispositionNote: 'اتفقنا' });
  });

  it.each(['Refused', 'NoAnswer', 'WrongNumber'] as const)('refuses a deposit with %s', (result) => {
    const parsed = contactAttemptSchema.safeParse({
      expectedUpdatedAt: at,
      result,
      deposit: { amount: '100.00', channel: 'InstaPay' },
    });
    expect(issues(parsed)).toContain('deposit:not_allowed');
  });

  it.each(['Confirmed', 'NoAnswer', 'WrongNumber'] as const)('refuses a disposition with %s', (result) => {
    const parsed = contactAttemptSchema.safeParse({ expectedUpdatedAt: at, result, disposition: 'Kept' });
    expect(issues(parsed)).toContain('disposition:not_allowed');
  });

  it('refuses a 501-character note and a missing expectedUpdatedAt', () => {
    expect(
      issues(contactAttemptSchema.safeParse({ expectedUpdatedAt: at, result: 'NoAnswer', notes: 'x'.repeat(501) })),
    ).toContain('notes:too_long');
    expect(issues(contactAttemptSchema.safeParse({ result: 'NoAnswer' }))).toContain('expectedUpdatedAt:required');
  });
});

describe('depositInputSchema', () => {
  it.each(['0', '0.00', '-1', '10.005', 'abc'])('refuses the amount %s', (amount) => {
    expect(issues(depositInputSchema.safeParse({ amount, channel: 'InstaPay' }))[0]).toMatch(/^amount:/);
  });

  it('refuses a blank or 61-character channel and a 101-character reference', () => {
    expect(issues(depositInputSchema.safeParse({ amount: '10', channel: '   ' }))).toContain('channel:required');
    expect(issues(depositInputSchema.safeParse({ amount: '10', channel: 'x'.repeat(61) }))).toContain(
      'channel:too_long',
    );
    expect(
      issues(depositInputSchema.safeParse({ amount: '10', channel: 'InstaPay', reference: 'x'.repeat(101) })),
    ).toContain('reference:too_long');
  });

  it('accepts two decimals and keeps the channel as typed', () => {
    expect(depositInputSchema.parse({ amount: '250.5', channel: 'تحويل بنكي' })).toEqual({
      amount: '250.50',
      channel: 'تحويل بنكي',
      reference: null,
    });
  });
});

describe('setDepositSchema and orderActionSchema', () => {
  it('need expectedUpdatedAt', () => {
    expect(issues(orderActionSchema.safeParse({}))).toContain('expectedUpdatedAt:required');
    expect(setDepositSchema.parse({ expectedUpdatedAt: at, amount: '1', channel: 'Cash' })).toEqual({
      expectedUpdatedAt: at,
      amount: '1.00',
      channel: 'Cash',
      reference: null,
    });
  });
});

describe('cancelOrderSchema', () => {
  it('requires a trimmed reason of 1 to 200 characters', () => {
    expect(issues(cancelOrderSchema.safeParse({ expectedUpdatedAt: at, reason: '  ' }))).toContain('reason:required');
    expect(issues(cancelOrderSchema.safeParse({ expectedUpdatedAt: at, reason: 'x'.repeat(201) }))).toContain(
      'reason:too_long',
    );
    expect(cancelOrderSchema.parse({ expectedUpdatedAt: at, reason: ' غيّر رأيه ' })).toEqual({
      expectedUpdatedAt: at,
      reason: 'غيّر رأيه',
      disposition: null,
      dispositionNote: null,
    });
  });

  it('takes an optional disposition with a note of at most 200', () => {
    expect(
      issues(
        cancelOrderSchema.safeParse({
          expectedUpdatedAt: at,
          reason: 'x',
          disposition: 'Lost',
        }),
      )[0],
    ).toMatch(/^disposition:/);
    expect(
      issues(
        cancelOrderSchema.safeParse({
          expectedUpdatedAt: at,
          reason: 'x',
          disposition: 'Kept',
          dispositionNote: 'x'.repeat(201),
        }),
      ),
    ).toContain('dispositionNote:too_long');
  });
});
