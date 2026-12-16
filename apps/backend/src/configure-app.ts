import {
  INestApplication,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { SentryGlobalFilter } from '@sentry/nestjs/setup';
import { validationError } from './common/errors/api-error';
import { HttpExceptionFilter } from './common/errors/http-exception.filter';
import { webOrigins } from './infrastructure/config/web-origins';

export function configureApp(app: INestApplication): void {
  const adapterHost = app.get(HttpAdapterHost);
  // Sentry reports and answers what nothing else handles; HttpExceptions get
  // the one error shape (research.md R11).
  app.useGlobalFilters(
    new SentryGlobalFilter(adapterHost.httpAdapter),
    new HttpExceptionFilter(adapterHost),
  );
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new StandardSchemaValidationPipe({ exceptionFactory: validationError }),
  );
  app.enableShutdownHooks();

  const config = app.get(ConfigService);
  const origins = webOrigins(
    config.getOrThrow<string>('WEB_ORIGIN'),
    config.get<string>('NODE_ENV'),
  );
  app.enableCors({
    origin: origins,
    credentials: true,
  });
  // State-changing requests from another origin's page are refused
  // (research.md R2). It checks Origin and Sec-Fetch-Site, so there is no
  // token for the web app or the tests to carry. The web app is same-origin
  // (Vite proxy, Nginx); WEB_ORIGIN is listed for a split dev setup.
  app.enableCsrfProtection({ trustedOrigins: origins });

  // The throttler limits by client address (research.md R10). Nginx, the one
  // proxy, reaches the API over loopback or the Docker network, and puts the
  // client's address (from Cloudflare) in X-Forwarded-For.
  const http = adapterHost.httpAdapter.getInstance<{ set?: (key: string, value: unknown) => void }>();
  http.set?.('trust proxy', 'loopback, uniquelocal');
}
