import * as Sentry from '@sentry/nestjs';
import { scrubSentryEvent } from '@orderflow/shared';

const dsn = process.env.SENTRY_DSN;

Sentry.init({
  dsn: dsn || undefined,
  enabled: Boolean(dsn),
  environment: process.env.NODE_ENV,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
  },
  beforeSend(event) {
    return scrubSentryEvent(event);
  },
});
