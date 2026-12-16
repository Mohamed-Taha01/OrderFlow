import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@orderflow/shared';
import * as Sentry from '@sentry/nestjs';
import { ApiError } from '../errors/api-error';
import { TenantService } from '../tenant/tenant.service';
import type { CurrentMember, MemberRequest } from './current-member';
import { REQUIRED_PERMISSION } from './require-permission.decorator';

/** True when `member` holds `key`. `members.manage` belongs to the owner alone (plan.md §10). */
export function hasPermission(member: CurrentMember, key: PermissionKey): boolean {
  if (member.isOwner) return true;
  if (key === 'members.manage') return false;
  return member.permissions.includes(key);
}

/**
 * Third global guard (research.md R6), after ActiveMemberGuard. A route with
 * `@RequirePermission(key)` refuses a member without the box with 403
 * `permission_denied`, and first writes one `permission_denials` row in its
 * own committed transaction, so the refusal is on record though the request
 * fails (constitution IV, SC-005).
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  private readonly logger = new Logger(PermissionGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly tenant: TenantService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const key = this.reflector.getAllAndOverride<PermissionKey | undefined>(REQUIRED_PERMISSION, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!key) return true;

    const member = context.switchToHttp().getRequest<MemberRequest>().member;
    if (!member) {
      // ActiveMemberGuard sets it on every route that needs a store. A
      // permission on a @NoStoreRequired route is a bug: refuse it.
      throw new ApiError(HttpStatus.FORBIDDEN, 'permission_denied', `Missing permission ${key}.`);
    }
    if (hasPermission(member, key)) return true;

    await this.recordDenial(member, key);
    throw new ApiError(HttpStatus.FORBIDDEN, 'permission_denied', `Missing permission ${key}.`, {
      permission: key,
    });
  }

  /** A failed write is reported, never turned into a different answer. */
  private async recordDenial(member: CurrentMember, key: PermissionKey): Promise<void> {
    try {
      await this.tenant.withTenant(member.storeId, (tx) =>
        tx.permissionDenial.create({
          data: { storeId: member.storeId, userId: member.userId, permissionKey: key },
        }),
      );
    } catch (error) {
      this.logger.error('A permission denial could not be recorded.');
      Sentry.captureException(error);
    }
  }
}
