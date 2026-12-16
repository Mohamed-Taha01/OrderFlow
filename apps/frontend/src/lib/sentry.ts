import * as Sentry from '@sentry/react'
import { scrubSentryEvent } from '@orderflow/shared'

export function initSentry(): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN
  Sentry.init({
    dsn: dsn || undefined,
    enabled: Boolean(dsn),
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
    },
    beforeSend(event) {
      return scrubSentryEvent(event)
    },
  })
}
