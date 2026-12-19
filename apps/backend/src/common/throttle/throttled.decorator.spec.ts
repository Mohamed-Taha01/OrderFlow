import { throttlerOptions, trackingNumberTracker } from './throttled.decorator';

describe('trackingNumberTracker (specs/010-shipping-tracking research.md R12)', () => {
  const tracker = (body: unknown) => trackingNumberTracker({ body } as Record<string, unknown>);

  it('keys by the order number as the lookup schema normalises it', () => {
    expect(tracker({ orderNumber: ' runx-2612-0042 ' })).toBe('tracking:RUNX-2612-0042');
    expect(tracker({ orderNumber: 'RUNX 2612 0042' })).toBe(tracker({ orderNumber: 'runx-2612-0042'.replace(/-/g, ' ') }));
    expect(tracker({ orderNumber: 'runx-2612-0042', phone: '01012345678' })).toBe(
      tracker({ orderNumber: 'RUNX-2612-0042', phone: '01099999999' }),
    );
  });

  it('counts a missing or malformed body under one shared key', () => {
    expect(tracker(undefined)).toBe('tracking:');
    expect(tracker({})).toBe('tracking:');
    expect(tracker({ orderNumber: 42 })).toBe('tracking:');
  });

  it('caps the key at the schema’s 40 characters', () => {
    expect(tracker({ orderNumber: 'x'.repeat(500) })).toBe(`tracking:${'X'.repeat(40)}`);
  });

  it('declares both tracking limits', () => {
    const limits = Array.isArray(throttlerOptions) ? throttlerOptions : throttlerOptions.throttlers;
    expect(limits.find((limit) => limit.name === 'tracking')).toMatchObject({ ttl: 60_000, limit: 10 });
    expect(limits.find((limit) => limit.name === 'trackingNumber')).toMatchObject({ ttl: 900_000, limit: 20 });
  });
});
