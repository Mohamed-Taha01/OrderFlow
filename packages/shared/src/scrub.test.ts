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
