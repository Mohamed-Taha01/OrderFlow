import { AsyncLocalStorage } from 'node:async_hooks';
import { type MailLocale, mailLocale } from './mail-layout';

const storage = new AsyncLocalStorage<MailLocale>();

/**
 * The language of the screen that asked for a mail. The admin sends its
 * locale as Accept-Language; Arabic is the default.
 */
export function localeFromHeader(header: string | undefined): MailLocale {
  return mailLocale(header?.trim().slice(0, 2).toLowerCase());
}

/**
 * Runs `fn` with the mail locale set. @nestjs/authentication calls our mail
 * handlers with only the link, so the locale travels with the async context
 * of the request instead.
 */
export function withMailLocale<T>(locale: MailLocale, fn: () => T): T {
  return storage.run(locale, fn);
}

export function currentMailLocale(): MailLocale {
  return storage.getStore() ?? 'ar';
}
