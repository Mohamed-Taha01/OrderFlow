import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { localeFromHeader, withMailLocale } from './mail-locale';

/** Mails a request sends use the language of the screen that sent it (Accept-Language). */
@Injectable()
export class MailLocaleInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const request = context.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>();
    const locale = localeFromHeader(request.headers['accept-language']);
    return new Observable((subscriber) =>
      withMailLocale(locale, () => next.handle().subscribe(subscriber)),
    );
  }
}
