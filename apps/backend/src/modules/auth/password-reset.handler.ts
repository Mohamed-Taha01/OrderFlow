import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  type PasswordResetAccount,
  type PasswordResetLink,
  PasswordResetHandler as BaseHandler,
} from '@nestjs/authentication';
import { Mailer } from '@nestjs/mail';
import { currentMailLocale } from '../../infrastructure/mail/mail-locale';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { PasswordResetMail } from './mail/password-reset.mail';

/**
 * "Forgot password" for accounts that have a password (data-model.md
 * `users.password_hash`). An invited employee who has not accepted yet has
 * none, and gets no reset link: the invitation is their way in (E-12).
 */
@Injectable()
export class PasswordResetHandler extends BaseHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('passwordReset', this);
  }

  async findUser(email: string): Promise<PasswordResetAccount | null> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, passwordHash: true },
    });
    return user?.passwordHash ? user : null;
  }

  async send(link: PasswordResetLink): Promise<void> {
    await this.mailer.send(PasswordResetMail, {
      to: link.email,
      data: { url: link.url, expiresAt: link.expiresAt },
      locale: currentMailLocale(),
    });
  }

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash } });
  }
}
