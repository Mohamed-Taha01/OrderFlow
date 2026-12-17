import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@orderflow/shared';
import { ApiError } from '../errors/api-error';
import type { MemberRequest } from './current-member';
import { PermissionDenialService } from './permission-denial.service';
import { REQUIRED_PERMISSION } from './require-permission.decorator';

export { hasPermission } from './permission';

/**
 * Third global guard (research.md R6), after ActiveMemberGuard. A route with
 * `@RequirePermission(key)` refuses a member without the box with 403
 * `permission_denied`, and first writes one `permission_denials` row in its
 * own committed transaction, so the refusal is on record though the request
 * fails (constitution IV, SC-005).
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly denials: PermissionDenialService,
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
    await this.denials.require(member, key);
    return true;
  }
}
