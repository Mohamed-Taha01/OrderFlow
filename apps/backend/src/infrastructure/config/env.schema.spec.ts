import { validateEnv } from './env.schema';

const base = {
  DATABASE_URL: 'postgresql://orderflow_api:x@localhost:5432/orderflow',
  REDIS_URL: 'redis://localhost:6379',
  WEB_ORIGIN: 'http://localhost:5173',
  APP_URL: 'http://localhost:5173',
};

describe('validateEnv', () => {
  it('fills the mail defaults', () => {
    const env = validateEnv(base);
    expect(env.MAIL_URL).toBe('');
    expect(env.MAIL_FROM).toBe('OrderFlow <no-reply@localhost>');
    expect(env.MIGRATION_DATABASE_URL).toBeUndefined();
  });

  it('requires APP_URL, which every emailed link starts with', () => {
    const { APP_URL: _omitted, ...rest } = base;
    expect(() => validateEnv(rest)).toThrow(/APP_URL/);
  });

  it('keeps the owner and app-user settings when given', () => {
    const env = validateEnv({
      ...base,
      MIGRATION_DATABASE_URL: 'postgresql://orderflow:o@localhost/orderflow',
      APP_DATABASE_PASSWORD: 'secret',
    });
    expect(env.MIGRATION_DATABASE_URL).toContain('orderflow:o@');
    expect(env.APP_DATABASE_PASSWORD).toBe('secret');
  });

  it('refuses production without an SMTP URL, so links are never written to disk', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(/MAIL_URL/);
    expect(
      validateEnv({ ...base, NODE_ENV: 'production', MAIL_URL: 'smtp://u:p@mail:587' }).MAIL_URL,
    ).toBe('smtp://u:p@mail:587');
  });

  it('stores photos locally unless told otherwise', () => {
    const env = validateEnv(base);
    expect(env.STORAGE_DRIVER).toBe('local');
    expect(env.PHOTOS_PUBLIC_URL).toBeUndefined();
  });

  it('requires the bucket, its public address and keys for the s3 driver', () => {
    expect(() => validateEnv({ ...base, STORAGE_DRIVER: 's3' })).toThrow(
      /S3_BUCKET is required when STORAGE_DRIVER=s3/,
    );
    const env = validateEnv({
      ...base,
      STORAGE_DRIVER: 's3',
      PHOTOS_PUBLIC_URL: 'https://photos.example.com',
      S3_BUCKET: 'orderflow-photos',
      S3_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
      AWS_ACCESS_KEY_ID: 'id',
      AWS_SECRET_ACCESS_KEY: 'secret',
    });
    expect(env.S3_REGION).toBe('auto');
  });
});
