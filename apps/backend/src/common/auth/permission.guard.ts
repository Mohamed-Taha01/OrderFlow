import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiError } from '../errors/api-error';
import type { MemberRequest } from './current-member';
import { hasPermission } from './permission';
import { PermissionDenialService } from './permission-denial.service';
import { type PermissionRequirement, REQUIRED_PERMISSION } from './require-permission.decorator';

export { hasPermission } from './permission';

/**
 * Third global guard (research.md R6), after ActiveMemberGuard. A route with
 * `@RequirePermission(...keys)` refuses a member without every box (or,
 * with `@RequireAnyPermission`, without any of them) with 403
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
    const required = this.reflector.getAllAndOverride<PermissionRequirement | undefined>(REQUIRED_PERMISSION, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.keys.length === 0) return true;

    const member = context.switchToHttp().getRequest<MemberRequest>().member;
    if (!member) {
      // ActiveMemberGuard sets it on every route that needs a store. A
      // permission on a @NoStoreRequired route is a bug: refuse it.
      throw new ApiError(HttpStatus.FORBIDDEN, 'permission_denied', `Missing permission ${required.keys[0]}.`);
    }
    if (required.mode === 'any') {
      if (required.keys.some((key) => hasPermission(member, key))) return true;
      await this.denials.require(member, required.keys[0]);
      return true;
    }
    // One denial row, for the first missing key.
    const missing = required.keys.find((key) => !hasPermission(member, key));
    if (missing) await this.denials.require(member, missing);
    return true;
  }
}
