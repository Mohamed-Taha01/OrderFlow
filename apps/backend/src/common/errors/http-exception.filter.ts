import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { ApiErrorBody } from './api-error';

const CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  429: 'too_many_requests',
};

/**
 * Gives every HttpException the ApiErrorBody shape, including the ones Nest
 * and its packages throw (401 from the sign-in guard, 404 for an unknown
 * route, 429 from the throttler). Anything else falls through to Sentry's
 * filter, which reports it and answers 500.
 */
@Catch(HttpException)
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: HttpException, host: ArgumentsHost): void {
    const status = exception.getStatus();
    const response = exception.getResponse();
    const body: ApiErrorBody = isApiErrorBody(response)
      ? response
      : {
          // Nest and @nestjs/authentication put a machine code in `errorCode`
          // (`email_unverified`, `missing_credentials`): keep it.
          code:
            errorCodeOf(response) ??
            CODES[status] ??
            (status >= 500 ? 'server_error' : 'error'),
          message: messageOf(response, exception),
        };
    const { httpAdapter } = this.adapterHost;
    httpAdapter.reply(host.switchToHttp().getResponse(), body, status);
  }
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ApiErrorBody).code === 'string' &&
    typeof (value as ApiErrorBody).message === 'string'
  );
}

function errorCodeOf(response: string | object): string | undefined {
  if (typeof response !== 'object') return undefined;
  const code = (response as { errorCode?: unknown }).errorCode;
  return typeof code === 'string' ? code : undefined;
}

function messageOf(response: string | object, exception: HttpException): string {
  if (typeof response === 'string') return response;
  const message = (response as { message?: unknown }).message;
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) return message.join('; ');
  return exception.message;
}
