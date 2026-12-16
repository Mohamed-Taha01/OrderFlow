import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import {
  FileMailTransport,
  MailModule as NestMailModule,
  SmtpTransport,
} from '@nestjs/mail';
import { MailLocaleInterceptor } from './mail-locale.interceptor';
import { MailLogService } from './mail-log.service';

/**
 * Outgoing mail (research.md R3). MAIL_URL set: SMTP. Empty: each mail is
 * written to apps/backend/var/mail as an .eml file, so development needs no
 * mail server and the links can be opened from there. Tests replace the
 * transport with InMemoryMailTransport. LogMailTransport is never used: it
 * would put sign-in links in the logs.
 */
@Module({
  imports: [
    NestMailModule.forRootAsync({
      isGlobal: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url = config.get<string>('MAIL_URL') ?? '';
        return {
          transport: url
            ? new SmtpTransport({ url })
            : new FileMailTransport({
                directory: resolve(process.cwd(), 'var/mail'),
              }),
          from: config.getOrThrow<string>('MAIL_FROM'),
        };
      },
    }),
  ],
  providers: [{ provide: APP_INTERCEPTOR, useClass: MailLocaleInterceptor }, MailLogService],
})
export class MailModule {}
