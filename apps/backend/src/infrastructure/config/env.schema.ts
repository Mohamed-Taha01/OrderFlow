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
}).refine((env) => env.NODE_ENV !== 'production' || env.MAIL_URL !== '', {
  // Without it, production would write every confirmation, reset and
  // invitation link to the container's disk, and nobody could sign up.
  message: 'MAIL_URL must be an SMTP URL in production',
  path: ['MAIL_URL'],
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    throw new Error(`Invalid environment: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
