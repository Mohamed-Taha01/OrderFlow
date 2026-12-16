import { Injectable, Logger } from '@nestjs/common';
import {
  AuthenticationRegistry,
  type EmailVerificationLink,
  EmailVerificationHandler as BaseHandler,
} from '@nestjs/authentication';
import { Mailer } from '@nestjs/mail';
import { currentMailLocale } from '../../infrastructure/mail/mail-locale';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { EmailConfirmationMail } from './mail/email-confirmation.mail';

/**
 * Delivers confirmation links and records a confirmed address
 * (decision E-13, data-model.md `users.email_verified_at`).
 */
@Injectable()
export class EmailVerificationHandler extends BaseHandler {
  private readonly logger = new Logger(EmailVerificationHandler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('emailVerification', this);
  }

  async send(link: EmailVerificationLink): Promise<void> {
    await this.mailer.send(EmailConfirmationMail, {
      to: link.email,
      data: { url: link.url, expiresAt: link.expiresAt },
      locale: currentMailLocale(),
    });
  }

  /** Only while the address is still the one the link was sent to. */
  async markVerified(userId: string, email: string): Promise<boolean> {
    const { count } = await this.prisma.user.updateMany({
      where: { id: userId, email },
      data: { emailVerifiedAt: new Date() },
    });
    if (count === 0) {
      this.logger.warn('A confirmation link matched no current address.');
    }
    return count > 0;
  }
}
