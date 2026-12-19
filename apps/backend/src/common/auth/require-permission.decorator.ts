import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '@orderflow/shared';

export const REQUIRED_PERMISSION = 'orderflow:required-permission';

/** What a route needs: every key (`all`) or at least one (`any`). */
export interface PermissionRequirement {
  mode: 'all' | 'any';
  keys: readonly PermissionKey[];
}

/**
 * The permission boxes an admin route needs (plan.md §10). PermissionGuard
 * refuses a member without every one of them and logs the first missing key.
 * The owner always passes. Two keys serve an action plan.md gives two boxes,
 * such as an adjustment that resolves a discrepancy
 * (specs/009-fulfillment-close research.md R4).
 */
export const RequirePermission = (key: PermissionKey, ...more: PermissionKey[]) =>
  SetMetadata(REQUIRED_PERMISSION, { mode: 'all', keys: [key, ...more] } satisfies PermissionRequirement);

/**
 * A read route open to any of several boxes, such as the preparation view for
 * preparers, reviewers, packers, and resolvers. With none, the denial row
 * names the first key.
 */
export const RequireAnyPermission = (key: PermissionKey, ...more: PermissionKey[]) =>
  SetMetadata(REQUIRED_PERMISSION, { mode: 'any', keys: [key, ...more] } satisfies PermissionRequirement);
