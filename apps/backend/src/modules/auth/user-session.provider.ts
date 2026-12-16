import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  type SessionRecord,
  SessionCookieProvider,
} from '@nestjs/authentication';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { AuthUser } from './auth-user';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cookie sessions (research.md R2). Loads the user on every request, so a
 * deleted user's session ends; whether their membership is still active is
 * the ActiveMemberGuard's job.
 */
@Injectable()
export class UserSessionProvider extends SessionCookieProvider<AuthUser> {
  constructor(
    private readonly prisma: PrismaService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  protected async validate(session: SessionRecord): Promise<AuthUser | null> {
    if (!UUID.test(session.userId)) return null;
    const user = await this.prisma.user.findUnique({
      where: { id: session.userId },
      select: { id: true, email: true, emailVerifiedAt: true, passwordHash: true },
    });
    // An invited user who has not set a password has no session to keep.
    if (!user || user.passwordHash === null) return null;
    return {
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerifiedAt !== null,
    };
  }
}
