process.env.NODE_ENV ??= 'test';
process.env.APP_URL ??= 'http://localhost:5173';
process.env.DATABASE_URL ??=
  'postgresql://orderflow:orderflow@localhost:5432/orderflow';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.WEB_ORIGIN ??= 'http://localhost:5173';
process.env.PORT ??= '3000';
process.env.SENTRY_DSN ??= '';
