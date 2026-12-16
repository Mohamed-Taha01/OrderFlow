import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { PermissionKey } from '@orderflow/shared';

/**
 * The caller's place in their store, put on the request by
 * ActiveMemberGuard. Every admin service call takes its store from here,
 * never from the URL or the body (FR-019).
 */
export interface CurrentMember {
  userId: string;
  storeId: string;
  membershipId: string;
  isOwner: boolean;
  permissions: readonly PermissionKey[];
}

export interface MemberRequest {
  user?: { id: string } | null;
  member?: CurrentMember;
}

/** `@Member() member: CurrentMember` in an admin handler. */
export const Member = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CurrentMember => {
    const member = context.switchToHttp().getRequest<MemberRequest>().member;
    if (!member) {
      throw new Error(
        '@Member() used on a route that ActiveMemberGuard did not check.',
      );
    }
    return member;
  },
);
