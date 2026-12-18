import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Mailer } from '@nestjs/mail';
import type {
  AddMemberInput,
  MemberSummary,
  PermissionKey,
  UpdateMemberInput,
} from '@orderflow/shared';
import * as Sentry from '@sentry/nestjs';
import type { CurrentMember } from '../../common/auth/current-member';
import { ApiError, isUniqueViolation } from '../../common/errors/api-error';
import type { Tx } from '../../common/tenant/with-tenant';
import { TenantService } from '../../common/tenant/tenant.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { MemberInvitationMail } from './mail/member-invitation.mail';
import {
  checkAddMember,
  checkMemberChange,
  checkResendInvitation,
  type MemberRuleError,
} from './member-rules';

/** E-12: an invitation link lasts 72 hours. */
const INVITATION_TTL_MS = 72 * 60 * 60 * 1000;

const memberSelect = {
  id: true,
  isOwner: true,
  status: true,
  permissions: true,
  createdAt: true,
  user: { select: { id: true, email: true, passwordHash: true } },
} as const;

type MemberRow = {
  id: string;
  isOwner: boolean;
  status: 'Active' | 'Disabled';
  permissions: string[];
  user: { id: string; email: string; passwordHash: string | null };
};

function summary(row: MemberRow): MemberSummary {
  return {
    id: row.id,
    email: row.user.email,
    isOwner: row.isOwner,
    status: row.status,
    invited: row.user.passwordHash === null,
    permissions: row.permissions as PermissionKey[],
  };
}

function ruleError(error: MemberRuleError | 'already_accepted'): ApiError {
  switch (error) {
    case 'owner_only':
      return new ApiError(HttpStatus.FORBIDDEN, 'permission_denied', 'Only the owner manages members.');
    case 'owner_locked':
      return new ApiError(HttpStatus.CONFLICT, 'owner_locked', 'The owner cannot be changed.');
    case 'already_accepted':
      return new ApiError(HttpStatus.CONFLICT, 'already_accepted', 'The member already set a password.');
    case 'invalid_permissions':
      return new ApiError(HttpStatus.BAD_REQUEST, 'invalid_input', 'Invalid permissions.', {
        permissions: 'invalid_permissions',
      });
  }
}

const notFound = () => new ApiError(HttpStatus.NOT_FOUND, 'not_found', 'No such member.');

/** The SHA-256 the database keeps instead of the token. */
export function invitationTokenHash(token: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(createHash('sha256').update(token, 'utf8').digest());
}

interface PendingMail {
  email: string;
  token: string;
  expiresAt: Date;
  storeName: string;
  language: string;
}

/**
 * The owner's employees (FR-015 to FR-018c, research.md R4). Every query
 * runs inside `withTenant(member.storeId)`, so an id from another store is
 * simply not found (FR-019). Only the owner reaches these methods: the
 * controller requires `members.manage`, which is the owner's alone, and
 * member-rules checks it again.
 */
@Injectable()
export class MembersService {
  private readonly logger = new Logger(MembersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantService,
    private readonly mailer: Mailer,
    private readonly config: ConfigService,
  ) {}

  /**
   * The email of each user in `userIds`, for authors on an order's timeline
   * (specs/006-admin-orders research.md R10). Users have no display name yet.
   */
  async emailsOf(tx: Tx, userIds: readonly string[]): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();
    const users = await tx.user.findMany({
      where: { id: { in: [...new Set(userIds)] } },
      select: { id: true, email: true },
    });
    return new Map(users.map((user) => [user.id, user.email]));
  }

  async list(member: CurrentMember): Promise<MemberSummary[]> {
    const rows = await this.tenant.withTenant(member.storeId, (tx) =>
      tx.storeMembership.findMany({
        where: { storeId: member.storeId },
        select: memberSelect,
        orderBy: [{ isOwner: 'desc' }, { createdAt: 'asc' }],
      }),
    );
    return rows.map(summary);
  }

  /**
   * One transaction creates the account without a password, the membership
   * with the ticked boxes, and the invitation. The mail goes after commit:
   * if it fails, the owner sends a new link.
   */
  async add(member: CurrentMember, input: AddMemberInput): Promise<MemberSummary> {
    const refused = checkAddMember(member, input.permissions);
    if (refused) throw ruleError(refused);

    let result: { row: MemberRow; mail: PendingMail };
    try {
      result = await this.tenant.withTenant(member.storeId, async (tx) => {
        const user = await tx.user.create({ data: { email: input.email }, select: { id: true } });
        const row = await tx.storeMembership.create({
          data: {
            storeId: member.storeId,
            userId: user.id,
            permissions: [...input.permissions],
          },
          select: memberSelect,
        });
        const mail = await this.openInvitation(tx, member, row.id, input.email);
        return { row, mail };
      });
    } catch (error) {
      // FR-018: one account, one store. An existing account is never added.
      if (isUniqueViolation(error, 'users_email_key')) {
        throw new ApiError(HttpStatus.CONFLICT, 'email_taken', 'This email already has an account.', {
          email: 'email_taken',
        });
      }
      throw error;
    }
    await this.sendInvitation(result.mail);
    return summary(result.row);
  }

  async update(member: CurrentMember, id: string, input: UpdateMemberInput): Promise<MemberSummary> {
    const row = await this.tenant.withTenant(member.storeId, async (tx) => {
      const target = await tx.storeMembership.findFirst({
        where: { id, storeId: member.storeId },
        select: { isOwner: true },
      });
      if (!target) throw notFound();
      const refused = checkMemberChange(member, target, input);
      if (refused) throw ruleError(refused);
      return tx.storeMembership.update({
        where: { id },
        data: {
          ...(input.permissions ? { permissions: [...input.permissions] } : {}),
          ...(input.status ? { status: input.status } : {}),
        },
        select: memberSelect,
      });
    });
    return summary(row);
  }

  /** FR-018a: a new link makes every earlier one unusable. */
  async resendInvitation(member: CurrentMember, id: string): Promise<void> {
    const mail = await this.tenant.withTenant(member.storeId, async (tx) => {
      const target = await tx.storeMembership.findFirst({
        where: { id, storeId: member.storeId },
        select: { isOwner: true, user: { select: { email: true, passwordHash: true } } },
      });
      if (!target) throw notFound();
      const refused = checkResendInvitation(member, {
        isOwner: target.isOwner,
        invited: target.user.passwordHash === null,
      });
      if (refused) throw ruleError(refused);
      await tx.memberInvitation.updateMany({
        where: { storeId: member.storeId, membershipId: id, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return this.openInvitation(tx, member, id, target.user.email);
    });
    await this.sendInvitation(mail);
  }

  /**
   * E-12, research.md R4: sets the password of an invited employee and
   * confirms their email, in one transaction that locks the invitation.
   * Null for an unknown, used, revoked, or expired link, and for a disabled
   * member or store: nothing changes then.
   */
  async acceptInvitation(
    token: string,
    passwordHash: string,
  ): Promise<{ userId: string; email: string } | null> {
    const tokenHash = invitationTokenHash(token);
    // The one read before the store is known (contracts/database.md).
    const [found] = await this.prisma.$queryRaw<{ id: string; store_id: string }[]>`
      SELECT id, store_id FROM find_invitation(${tokenHash})`;
    if (!found) return null;

    return this.tenant.withTenant(found.store_id, async (tx) => {
      const [invitation] = await tx.$queryRaw<
        {
          membership_id: string;
          user_id: string;
          email: string;
          has_password: boolean;
          member_status: string;
          store_status: string;
        }[]
      >`
        SELECT i.membership_id, m.user_id, u.email, u.password_hash IS NOT NULL AS has_password,
               m.status::text AS member_status, s.status::text AS store_status
          FROM member_invitations i
          JOIN store_memberships m ON m.store_id = i.store_id AND m.id = i.membership_id
          JOIN users u ON u.id = m.user_id
          JOIN stores s ON s.id = i.store_id
         WHERE i.id = ${found.id}::uuid
           AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
           FOR UPDATE OF i`;
      if (
        !invitation ||
        invitation.has_password ||
        invitation.member_status !== 'Active' ||
        invitation.store_status !== 'Active'
      ) {
        return null;
      }
      await tx.user.update({
        where: { id: invitation.user_id },
        data: { passwordHash, emailVerifiedAt: new Date() },
      });
      await tx.memberInvitation.update({
        where: { id: found.id },
        data: { usedAt: new Date() },
      });
      return { userId: invitation.user_id, email: invitation.email };
    });
  }

  private async openInvitation(
    tx: Tx,
    member: CurrentMember,
    membershipId: string,
    email: string,
  ): Promise<PendingMail> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
    await tx.memberInvitation.create({
      data: {
        storeId: member.storeId,
        membershipId,
        tokenHash: invitationTokenHash(token),
        expiresAt,
        createdBy: member.userId,
      },
    });
    const store = await tx.store.findUniqueOrThrow({
      where: { id: member.storeId },
      select: { name: true, defaultLanguage: true },
    });
    return { email, token, expiresAt, storeName: store.name, language: store.defaultLanguage };
  }

  /** The member is saved: a failed mail is reported, and the owner can send a new link. */
  private async sendInvitation(mail: PendingMail): Promise<void> {
    const url = new URL('/accept-invitation', this.config.getOrThrow<string>('APP_URL'));
    url.searchParams.set('token', mail.token);
    try {
      await this.mailer.send(MemberInvitationMail, {
        to: mail.email,
        data: { storeName: mail.storeName, url: url.toString(), expiresAt: mail.expiresAt },
        // The employee has no language of their own yet: the store's (T054).
        locale: mail.language,
      });
    } catch (error) {
      this.logger.error('An invitation mail could not be sent.');
      Sentry.captureException(error);
    }
  }
}
