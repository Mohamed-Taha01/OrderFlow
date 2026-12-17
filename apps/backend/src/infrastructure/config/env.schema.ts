import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  /** The API's login, `orderflow_api`: not the table owner, so RLS applies. */
  DATABASE_URL: z.string().min(1),
  /** The owner. Only migrations and `db:app-user` use it, never the running API. */
  MIGRATION_DATABASE_URL: z.string().optional(),
  APP_DATABASE_PASSWORD: z.string().optional(),
  REDIS_URL: z.string().min(1),
  WEB_ORIGIN: z.url(),
  /** The admin's address. Links in emails start with it. */
  APP_URL: z.url(),
  /** Empty: mails are written to `var/mail` as .eml files. */
  MAIL_URL: z.string().optional().default(''),
  MAIL_FROM: z.string().min(1).default('OrderFlow <no-reply@localhost>'),
  SENTRY_DSN: z.string().optional().default(''),
  /**
   * Where product photos live (research.md R1). `local`: `var/uploads`, served
   * by the API at `/api/files`. `s3`: a public Cloudflare R2 bucket.
   */
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  /** Public base address of the photos. Local default: `${APP_URL}/api/files`. */
  PHOTOS_PUBLIC_URL: z.url().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().optional().default('auto'),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
}).refine((env) => env.NODE_ENV !== 'production' || env.MAIL_URL !== '', {
  // Without it, production would write every confirmation, reset and
  // invitation link to the container's disk, and nobody could sign up.
  message: 'MAIL_URL must be an SMTP URL in production',
  path: ['MAIL_URL'],
}).superRefine((env, ctx) => {
  if (env.STORAGE_DRIVER !== 's3') return;
  // The bucket and its public address must be named, or uploads would fail
  // only when the first merchant adds a photo.
  for (const key of [
    'PHOTOS_PUBLIC_URL',
    'S3_BUCKET',
    'S3_ENDPOINT',
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
  ] as const) {
    if (!env[key]) {
      ctx.addIssue({ code: 'custom', message: `${key} is required when STORAGE_DRIVER=s3`, path: [key] });
    }
  }
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    throw new Error(`Invalid environment: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
