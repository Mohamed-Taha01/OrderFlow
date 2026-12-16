import { applyDecorators, UseGuards } from '@nestjs/common';
import { SkipThrottle, ThrottlerGuard, type ThrottlerModuleOptions } from '@nestjs/throttler';
import type { Request } from 'express';

const MINUTE = 60_000;

/**
 * research.md R10. Two separate limits: `ip`, 5 a minute per client address
 * on each throttled route; and `email`, 10 sign-ins in 15 minutes per
 * account address, whatever the client address, so one account attacked
 * from many addresses is still limited. In memory: the pilot runs one API
 * instance.
 */
export const throttlerOptions: ThrottlerModuleOptions = [
  { name: 'ip', ttl: MINUTE, limit: 5 },
  {
    name: 'email',
    ttl: 15 * MINUTE,
    limit: 10,
    getTracker: (req: Record<string, unknown>) => {
      const body = (req as unknown as Request).body as { email?: unknown } | undefined;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      return `email:${email}`;
    },
  },
];

/**
 * Limits a public auth route. Only sign-in adds the per-email limit. The
 * guard is on the route, not global: the other routes have no limits.
 */
export function Throttled({ byEmail = false }: { byEmail?: boolean } = {}) {
  return applyDecorators(
    UseGuards(ThrottlerGuard),
    ...(byEmail ? [] : [SkipThrottle({ email: true })]),
  );
}
