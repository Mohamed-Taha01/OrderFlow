import { applyDecorators, UseGuards } from '@nestjs/common';
import { SkipThrottle, ThrottlerGuard, type ThrottlerModuleOptions } from '@nestjs/throttler';
import type { Request } from 'express';

const MINUTE = 60_000;

/**
 * Request limits, kept in `common` so any module's controller can use them
 * without importing another module (apps/backend/AGENTS.md).
 *
 * - `ip`: 5 a minute per client address on each throttled auth route
 *   (specs/002-store-onboarding research.md R10).
 * - `email`: 10 sign-ins in 15 minutes per account address, whatever the
 *   client address, so one account attacked from many addresses is still
 *   limited.
 * - `public`: 300 a minute per client address on the storefront's reads
 *   (specs/004-storefront research.md R12): far above a person browsing,
 *   low enough to slow a scraper.
 * - `checkout`: 30 storefront orders per 10 minutes per client address
 *   (specs/005-storefront-checkout research.md R7). Wide on purpose: Egyptian
 *   mobile carriers put many customers behind one address. The per-phone
 *   limit is counted in the database, not here.
 *
 * In memory: the pilot runs one API instance. Every guard runs every named
 * limit, so each decorator skips the limits that are not its own.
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
  { name: 'public', ttl: MINUTE, limit: 300 },
  { name: 'checkout', ttl: 10 * MINUTE, limit: 30 },
];

/**
 * Limits a public auth route. Only sign-in adds the per-email limit. The
 * guard is on the route, not global: the other routes have no limits.
 */
export function Throttled({ byEmail = false }: { byEmail?: boolean } = {}) {
  return applyDecorators(
    UseGuards(ThrottlerGuard),
    SkipThrottle({ public: true, checkout: true, ...(byEmail ? {} : { email: true }) }),
  );
}

/** Limits a storefront read: 300 a minute per client address, nothing else. */
export function PublicThrottled() {
  return applyDecorators(
    UseGuards(ThrottlerGuard),
    SkipThrottle({ ip: true, email: true, checkout: true }),
  );
}

/** Limits sending a storefront order: 30 per 10 minutes per client address, nothing else. */
export function CheckoutThrottled() {
  return applyDecorators(
    UseGuards(ThrottlerGuard),
    SkipThrottle({ ip: true, email: true, public: true }),
  );
}
