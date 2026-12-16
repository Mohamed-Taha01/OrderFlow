import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type EmailTokenPurpose,
  type EmailTokenRecord,
  type EmailTokenStore,
  type SessionRecord,
  type SessionStore,
} from '@nestjs/authentication';
import {
  Prisma,
  type PrismaClient,
} from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

type Db = Pick<
  PrismaClient,
  'authSession' | 'authEmailToken' | '$queryRaw' | '$executeRaw'
>;

interface SessionRow {
  id: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
  lastActiveAt: Date;
  mfa: string | null;
  metadata: Prisma.JsonValue | null;
}

interface EmailTokenRow {
  id: string;
  purpose: string;
  user_id: string;
  email: string;
  fingerprint: string | null;
  created_at: Date;
  expires_at: Date;
}

export interface PrismaAuthStoreOptions {
  /** The most email tokens kept; past it, those that expire first go (the contract's bound). */
  maxPendingEmailTokens?: number;
}

/**
 * Sessions and emailed tokens for `@nestjs/authentication`, on Prisma
 * (research.md R1). Each method follows the rule written on its interface,
 * and `authenticationStoreContract()` checks them in
 * test/db/prisma-authentication-store.db-spec.ts. Optional fields come back
 * absent, never null.
 */
export class PrismaAuthStore implements SessionStore, EmailTokenStore {
  private readonly maxPending: number;

  constructor(
    private readonly db: Db,
    options: PrismaAuthStoreOptions = {},
  ) {
    this.maxPending = options.maxPendingEmailTokens ?? 10_000;
  }

  // ---------------------------------------------------------------- sessions

  async getSession(id: string): Promise<SessionRecord | undefined> {
    const row = await this.db.authSession.findUnique({ where: { id } });
    return row ? toSession(row) : undefined;
  }

  async createSession(record: SessionRecord): Promise<void> {
    // Keeps the table bounded: only sessions past their absolute expiry go.
    await this.db.authSession.deleteMany({
      where: { expiresAt: { lte: record.createdAt } },
    });
    await this.db.authSession.create({
      data: {
        id: record.id,
        userId: record.userId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        lastActiveAt: record.lastActiveAt,
        mfa: record.mfa ?? null,
        metadata:
          record.metadata === undefined
            ? Prisma.DbNull
            : (record.metadata as Prisma.InputJsonValue),
      },
    });
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    // One conditional write: never recreates a deleted session, never moves back.
    await this.db.authSession.updateMany({
      where: { id, lastActiveAt: { lt: lastActiveAt } },
      data: { lastActiveAt },
    });
  }

  async deleteSession(id: string): Promise<boolean> {
    const { count } = await this.db.authSession.deleteMany({ where: { id } });
    return count > 0;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.db.authSession.findMany({ where: { userId } });
    return rows.map(toSession);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.db.authSession.deleteMany({ where: { userId } });
  }

  // ------------------------------------------------------------ email tokens

  async saveEmailToken(record: EmailTokenRecord): Promise<void> {
    await this.db.authEmailToken.create({
      data: {
        id: record.id,
        purpose: record.purpose,
        userId: record.userId,
        email: record.email,
        fingerprint: record.fingerprint ?? null,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
      },
    });
    // Stay bounded: anyone can ask for a reset link.
    await this.db.authEmailToken.deleteMany({
      where: { expiresAt: { lte: record.createdAt } },
    });
    await this.db.$executeRaw`
      DELETE FROM auth_email_tokens
       WHERE id IN (
         SELECT id FROM auth_email_tokens
          ORDER BY expires_at DESC, id
         OFFSET ${this.maxPending}
       )`;
  }

  async consumeEmailToken(
    id: string,
    purpose: EmailTokenPurpose,
  ): Promise<EmailTokenRecord | undefined> {
    // One atomic get-and-delete: of concurrent calls, exactly one gets it.
    const rows = await this.db.$queryRaw<EmailTokenRow[]>`
      DELETE FROM auth_email_tokens
       WHERE id = ${id} AND purpose = ${purpose}
      RETURNING id, purpose, user_id, email, fingerprint, created_at, expires_at`;
    const row = rows[0];
    if (!row) return undefined;
    return {
      id: row.id,
      purpose: row.purpose as EmailTokenPurpose,
      userId: row.user_id,
      email: row.email,
      ...(row.fingerprint !== null && { fingerprint: row.fingerprint }),
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  }

  async deleteUserEmailTokens(
    userId: string,
    purpose: EmailTokenPurpose,
  ): Promise<void> {
    await this.db.authEmailToken.deleteMany({ where: { userId, purpose } });
  }
}

function toSession(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    userId: row.userId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastActiveAt: row.lastActiveAt,
    ...(row.mfa !== null && { mfa: row.mfa as SessionRecord['mfa'] }),
    ...(row.metadata !== null && {
      metadata: row.metadata as Record<string, unknown>,
    }),
  };
}

/** The app's store: registers itself as the module's sessions and email-token source. */
@Injectable()
export class PrismaAuthenticationStore extends PrismaAuthStore {
  constructor(prisma: PrismaService, storage: AuthenticationStorage) {
    super(prisma);
    storage.registerSource({ sessions: this, emailTokens: this });
  }
}
