import { describe, expect, it } from 'vitest';
import { scrubPii, scrubSentryEvent } from './scrub';

describe('scrubPii', () => {
  it('redacts phone and address fields and phone-shaped text', () => {
    const scrubbed = scrubPii({
      orderId: 'RUNX-2612-0042',
      phone: '+201012345678',
      phone_e164: '01012345678',
      street: '12 Nile',
      note: 'Call +20 10 1234 5678 on arrival',
      status: 'Ready',
    });

    expect(scrubbed).toEqual({
      orderId: 'RUNX-2612-0042',
      phone: '[redacted]',
      phone_e164: '[redacted]',
      street: '[redacted]',
      note: 'Call [redacted] on arrival',
      status: 'Ready',
    });
  });

  it('redacts the name and phone of an admin order row (specs/006-admin-orders R14)', () => {
    expect(
      scrubPii({ orderNumber: 'RUNX-2612-0042', customerName: 'منى أحمد', customerPhone: '+201012345678', total: '950.00' }),
    ).toEqual({ orderNumber: 'RUNX-2612-0042', customerName: '[redacted]', customerPhone: '[redacted]', total: '950.00' });
  });

  it('keeps no personal value of a checkout body (specs/005-storefront-checkout R12)', () => {
    const body = {
      checkoutKey: '7c1e4d2a-0000-4000-8000-000000000000',
      lines: [{ variantId: '7c1e4d2a-0000-4000-8000-000000000001', quantity: 2, unitPrice: '450.00' }],
      shippingFee: '50.00',
      customer: {
        fullName: 'منى أحمد',
        phone: '01012345678',
        governorate: 'Cairo',
        area: 'مدينة نصر',
        street: '١٢ شارع مكرم عبيد',
        landmark: 'بجوار البنك',
      },
      notes: 'اتصل على 01112345678 بعد الخامسة',
    };
    const text = JSON.stringify(scrubPii(body));
    for (const secret of ['منى', '01012345678', 'Cairo', 'مدينة نصر', 'مكرم', 'البنك', 'الخامسة', '01112345678']) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain('450.00');
  });

  it('keeps no free text of a confirmation, deposit, or cancellation body (specs/007-order-confirmation)', () => {
    const body = {
      result: 'Refused',
      notes: 'منى قالت لا',
      deposit: { amount: '200.00', channel: 'محفظة منى', reference: 'TX-منى' },
      reason: 'منى غيّرت رأيها',
      disposition: 'Kept',
      dispositionNote: 'منى وافقت',
    };
    const text = JSON.stringify(scrubPii(body));
    expect(text).not.toContain('منى');
    expect(text).toContain('200.00');
    expect(text).toContain('Kept');
  });
});

describe('scrubbing store contact details (specs/012-release-candidate R8)', () => {
  it('redacts the contact phone, email, and address of a settings body or a public store', () => {
    expect(
      scrubPii({
        name: 'Nour Shoes',
        contactPhone: '+201012345678',
        contact_address: 'Nasr City, Cairo',
        contactEmail: 'hello@nour.example',
        description: 'Shoes',
      }),
    ).toEqual({
      name: 'Nour Shoes',
      contactPhone: '[redacted]',
      contact_address: '[redacted]',
      contactEmail: '[redacted]',
      description: 'Shoes',
    });
  });
});

describe('scrubSentryEvent', () => {
  it('drops auth headers and cookies', () => {
    const scrubbed = scrubSentryEvent({
      message: 'failed for +201012345678',
      request: {
        headers: {
          authorization: 'Bearer secret',
          cookie: 'session=abc',
          'content-type': 'application/json',
        },
        cookies: { session: 'abc' },
      },
    });

    expect(scrubbed.message).toBe('failed for [redacted]');
    expect(scrubbed.request?.headers).toEqual({
      'content-type': 'application/json',
    });
    expect(scrubbed.request).not.toHaveProperty('cookies');
  });
});

describe('scrubbing secrets (week 2)', () => {
  it('redacts password and token fields wherever they are', () => {
    expect(
      scrubPii({
        data: { email: 'a@b.co', password: 'hunter2-long', newPassword: 'x', token: 'abc' },
        extra: { password_hash: '$scrypt$...', token_hash: 'ff', sid: 's' },
      }),
    ).toEqual({
      data: { email: 'a@b.co', password: '[redacted]', newPassword: '[redacted]', token: '[redacted]' },
      extra: { password_hash: '[redacted]', token_hash: '[redacted]', sid: '[redacted]' },
    });
  });

  it('redacts the token in an emailed link', () => {
    expect(
      scrubPii({ url: 'https://app.orderflow.com/reset-password?token=Zx9_-a&lang=ar' }),
    ).toEqual({ url: 'https://app.orderflow.com/reset-password?token=[redacted]&lang=ar' });
    expect(scrubPii('/accept-invitation?x=1&token=abc')).toBe('/accept-invitation?x=1&token=[redacted]');
  });

  it('drops the session and CSRF headers', () => {
    const scrubbed = scrubSentryEvent({
      request: {
        headers: {
          Cookie: 'sid=abc',
          'Set-Cookie': 'sid=abc; HttpOnly',
          'x-csrf-token': 't',
          accept: 'application/json',
        },
      },
    });
    expect(scrubbed.request.headers).toEqual({ accept: 'application/json' });
  });

  it('redacts the shipping agreement, the courier record, and a tracking lookup (specs/010)', () => {
    expect(
      scrubPii({
        courier: 'بوسطة',
        customerAgreementNote: 'وافقت منى على الباقي',
        customer_agreement_note: 'x',
        recipient: { recipientName: 'منى', phone: '+201012345678' },
        lookup: { orderNumber: 'RUNX-2612-0042', phone: '01012345678' },
        maskedPhone: '+20 10•• ••• 678',
      }),
    ).toEqual({
      courier: 'بوسطة',
      customerAgreementNote: '[redacted]',
      customer_agreement_note: '[redacted]',
      recipient: '[redacted]',
      lookup: { orderNumber: 'RUNX-2612-0042', phone: '[redacted]' },
      maskedPhone: '[redacted]',
    });
  });
});

