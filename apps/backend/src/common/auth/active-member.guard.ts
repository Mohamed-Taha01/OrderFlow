import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@orderflow/shared';
import { ApiError } from '../errors/api-error';
import { TenantService } from '../tenant/tenant.service';
import type { CurrentMember, MemberRequest } from './current-member';
import { NO_STORE_REQUIRED } from './no-store-required.decorator';

/**
 * Second global guard (research.md R6), after the sign-in guard. On every
 * route that needs a store, it loads the caller's one membership and its
 * store, and refuses a missing or disabled membership or a disabled store
 * with 403 `member_disabled`. It runs on every request, so disabling a
 * member takes effect on their next request (FR-020, constitution II).
 */
@Injectable()
export class ActiveMemberGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tenant: TenantService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const noStore = this.reflector.getAllAndOverride<boolean>(
      NO_STORE_REQUIRED,
      [context.getHandler(), context.getClass()],
    );
    if (noStore) return true;

    const request = context.switchToHttp().getRequest<MemberRequest>();
    const userId = request.user?.id;
    if (!userId) {
      // The sign-in guard lets only public routes through without a user.
      // A public route that is not marked @PublicRoute() is a bug.
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'unauthenticated',
        'Sign in first.',
      );
    }

    const membership = await this.tenant.withUser(userId, (tx) =>
      tx.storeMembership.findUnique({
        where: { userId },
        select: {
          id: true,
          storeId: true,
          isOwner: true,
          status: true,
          permissions: true,
          store: { select: { status: true } },
        },
      }),
    );

    if (
      !membership ||
      membership.status !== 'Active' ||
      membership.store.status !== 'Active'
    ) {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        'member_disabled',
        'You have no active access to a store.',
      );
    }

    const member: CurrentMember = {
      userId,
      storeId: membership.storeId,
      membershipId: membership.id,
      isOwner: membership.isOwner,
      permissions: membership.permissions as PermissionKey[],
    };
    request.member = member;
    return true;
  }
}
