import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '@orderflow/shared';

export const REQUIRED_PERMISSION = 'orderflow:required-permission';

/**
 * The permission box an admin route needs (plan.md §10). PermissionGuard
 * refuses a member without it and logs the refusal. The owner always passes.
 */
export const RequirePermission = (key: PermissionKey) => SetMetadata(REQUIRED_PERMISSION, key);
