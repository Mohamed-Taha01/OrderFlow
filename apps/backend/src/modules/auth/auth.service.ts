import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  EmailVerificationService,
  PasswordHasher,
  PasswordResetService,
  SignInService,
} from '@nestjs/authentication';
import type {
  AcceptInvitationInput,
  Me,
  PermissionKey,
  RegisterInput,
  ResetPasswordInput,
  SignInInput,
} from '@orderflow/shared';
import * as Sentry from '@sentry/nestjs';
import { ApiError, isUniqueViolation } from '../../common/errors/api-error';
import { TenantService } from '../../common/tenant/tenant.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { MembersService } from '../stores/members.service';
import type { AuthUser } from './auth-user';

/** Account flows (contracts/http-api.md § Auth). Passwords only pass through `PasswordHasher`. */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantService,
    private readonly hasher: PasswordHasher,
    private readonly signInService: SignInService,
    private readonly verification: EmailVerificationService,
    private readonly passwordReset: PasswordResetService,
    private readonly members: MembersService,
  ) {}

  /** Creates the account, signs it in on this browser, and mails the confirmation link. */
  async register(input: RegisterInput): Promise<Me> {
    const passwordHash = await this.hasher.hash(input.password);
    let user: { id: string; email: string };
    try {
      user = await this.prisma.user.create({
        data: { email: input.email, passwordHash },
        select: { id: true, email: true },
      });
    } catch (error) {
      if (isUniqueViolation(error, 'users_email_key')) {
        throw new ApiError(HttpStatus.CONFLICT, 'email_taken', 'This email is already registered.', {
          email: 'email_taken',
        });
      }
      throw error;
    }
    await this.signInService.signIn(user.id, { method: 'password' });
    await this.sendConfirmation(user);
    return this.me({ id: user.id, email: user.email, emailVerified: false });
  }

  /**
   * FR-004: a wrong password, an unknown email, and an account without a
   * password (an invitation not accepted yet) get the same answer, in the
   * same time: `verify()` checks a dummy hash when there is none.
   */
  async signIn(input: SignInInput): Promise<Me> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true, email: true, passwordHash: true, emailVerifiedAt: true },
    });
    const valid = await this.hasher.verify(input.password, user?.passwordHash ?? undefined);
    if (!user?.passwordHash || !valid) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'invalid_credentials',
        'The email or password is wrong.',
      );
    }
    if (this.hasher.needsRehash(user.passwordHash)) {
      const passwordHash = await this.hasher.hash(input.password);
      await this.prisma.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash },
        data: { passwordHash },
      });
    }
    await this.signInService.signIn(user.id, { method: 'password' });
    return this.me({ id: user.id, email: user.email, emailVerified: user.emailVerifiedAt !== null });
  }

  async signOut(): Promise<void> {
    await this.signInService.signOut();
  }

  /** FR-003: the same answer whether or not the address has an account; the mail goes out after it. */
  forgotPassword(email: string): void {
    this.passwordReset.request(email);
  }

  /** Sets the new password and ends every session of the account. */
  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const result = await this.passwordReset.reset(input.token, input.password);
    if (!result) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'link_invalid', 'This link is invalid, used, or expired.');
    }
  }

  /**
   * E-12: the employee sets a password from the emailed link, which also
   * confirms the email, then is signed in on this browser.
   */
  async acceptInvitation(input: AcceptInvitationInput): Promise<Me> {
    const passwordHash = await this.hasher.hash(input.password);
    const accepted = await this.members.acceptInvitation(input.token, passwordHash);
    if (!accepted) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'link_invalid',
        'This invitation is invalid, used, or expired.',
      );
    }
    await this.signInService.signIn(accepted.userId, { method: 'password' });
    return this.me({ id: accepted.userId, email: accepted.email, emailVerified: true });
  }

  async verifyEmail(token: string): Promise<void> {
    const verified = await this.verification.verify(token);
    if (!verified) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'link_invalid', 'This link is invalid, used, or expired.');
    }
  }

  /** A new confirmation link for a signed-in person who has not confirmed yet. */
  async resendConfirmation(user: AuthUser): Promise<void> {
    if (user.emailVerified) return;
    await this.sendConfirmation(user);
  }

  /**
   * Who is signed in, and their store. A disabled membership or store reads
   * as no membership, so the admin shows no store data (FR-020).
   */
  async me(user: AuthUser): Promise<Me> {
    const membership = await this.tenant.withUser(user.id, (tx) =>
      tx.storeMembership.findUnique({
        where: { userId: user.id },
        select: {
          isOwner: true,
          status: true,
          permissions: true,
          store: { select: { id: true, name: true, slug: true, storeCode: true, status: true } },
        },
      }),
    );
    const active =
      membership && membership.status === 'Active' && membership.store.status === 'Active';
    return {
      user: { id: user.id, email: user.email, emailVerified: user.emailVerified },
      disabled: membership !== null && !active,
      membership: active
        ? {
            storeId: membership.store.id,
            storeName: membership.store.name,
            slug: membership.store.slug,
            storeCode: membership.store.storeCode,
            isOwner: membership.isOwner,
            permissions: membership.permissions as PermissionKey[],
          }
        : null,
    };
  }

  /** The account is already saved: a failed mail is reported, and the person can resend. */
  private async sendConfirmation(user: { id: string; email: string }): Promise<void> {
    try {
      await this.verification.send(user);
    } catch (error) {
      this.logger.error('The confirmation mail could not be sent.');
      Sentry.captureException(error);
    }
  }
}
