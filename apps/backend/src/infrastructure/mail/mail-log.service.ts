import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { MailEvents } from '@nestjs/mail';
import * as Sentry from '@sentry/nestjs';
import type { Subscription } from 'rxjs';

/**
 * One log line per mail: sent (with the Message-ID, to find it in the
 * provider) or failed (and reported). Never the recipients: an address is
 * personal data, and logs keep none (constitution VII).
 */
@Injectable()
export class MailLogService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Mail');
  private subscription?: Subscription;

  constructor(private readonly events: MailEvents) {}

  onModuleInit(): void {
    this.subscription = this.events.events$.subscribe((event) => {
      const what = `${event.mail ?? 'mail'} via ${event.transport}`;
      if (event.type === 'sent') {
        this.logger.log(`${what} sent ${event.messageId} in ${event.durationMs} ms`);
      } else {
        this.logger.error(
          `${what} failed after ${event.attempts} attempt(s)${event.permanent ? ' (permanent)' : ''}: ${
            event.error instanceof Error ? event.error.message : String(event.error)
          }`,
        );
        Sentry.captureException(event.error);
      }
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }
}
