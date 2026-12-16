import { RealtimeGateway } from './realtime.gateway';

describe('RealtimeGateway', () => {
  it('answers a ping', () => {
    const gateway = new RealtimeGateway();
    expect(gateway.ping()).toEqual({ ok: true });
  });
});
