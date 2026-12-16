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
});
