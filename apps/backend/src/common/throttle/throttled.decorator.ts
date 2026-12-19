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
 * - `tracking`: 10 order lookups a minute per client address
 *   (specs/010-shipping-tracking research.md R12).
 * - `trackingNumber`: 20 lookups in 15 minutes per order number, whatever the
 *   client address, so one order guessed from many addresses is still
 *   limited.
 *
 * In memory: the pilot runs one API instance. Every guard runs every named
 * limit, so each decorator skips the limits that are not its own.
 */
/**
 * The order number a lookup names, normalised as the lookup schema does
 * (spaces removed, upper case), so case and spacing do not escape the limit.
 * A body without a number counts under one shared key.
 */
export function trackingNumberTracker(req: Record<string, unknown>): string {
  const body = (req as unknown as Request).body as { orderNumber?: unknown } | undefined;
  const number = typeof body?.orderNumber === 'string' ? body.orderNumber.replace(/\s+/g, '').toUpperCase() : '';
  return `tracking:${number.slice(0, 40)}`;
}

/** Each decorator runs only its own limits; these are everyone else's. */
const TRACKING_LIMITS = { tracking: true, trackingNumber: true };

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
  { name: 'tracking', ttl: MINUTE, limit: 10 },
  { name: 'trackingNumber', ttl: 15 * MINUTE, limit: 20, getTracker: (req) => trackingNumberTracker(req) },
];

/**
 * Limits a public auth route. Only sign-in adds the per-email limit. The
 * guard is on the route, not global: the other routes have no limits.
 */
export function Throttled({ byEmail = false }: { byEmail?: boolean } = {}) {
  return applyDecorators(
    UseGuards(ThrottlerGuard),
    SkipThrottle({ public: true, checkout: true, ...TRACKING_LIMITS, ...(byEmail ? {} : { email: true }) }),
  );
}

/** Limits a storefront read: 300 a minute per client address, nothing else. */
export function PublicThrottled() {
  return applyDecorators(
    UseGuards(ThrottlerGuard),
    SkipThrottle({ ip: true, email: true, checkout: true, ...TRACKING_LIMITS }),
  );
}

/** Limits sending a storefront order: 30 per 10 minutes per client address, nothing else. */
export function CheckoutThrottled() {
  return applyDecorators(
    UseGuards(ThrottlerGuard),
    SkipThrottle({ ip: true, email: true, public: true, ...TRACKING_LIMITS }),
  );
}

/**
 * Limits a customer's order lookup: 10 a minute per client address and 20 in
 * 15 minutes per order number (specs/010-shipping-tracking research.md R12).
 */
export function TrackingThrottled() {
  return applyDecorators(
    UseGuards(ThrottlerGuard),
    SkipThrottle({ ip: true, email: true, public: true, checkout: true }),
  );
}
