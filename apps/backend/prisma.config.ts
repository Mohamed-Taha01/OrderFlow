import { config } from 'dotenv';
import { resolve } from 'node:path';
import { defineConfig, env } from 'prisma/config';

config({ path: resolve(process.cwd(), '../../.env') });
config({ path: resolve(process.cwd(), '.env') });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // The owner: migrations and drift checks run as the role that owns the tables.
    // The API itself connects as orderflow_api (DATABASE_URL), which RLS applies to.
    url: env('MIGRATION_DATABASE_URL'),
  },
});
