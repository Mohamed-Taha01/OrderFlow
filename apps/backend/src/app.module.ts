import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { SentryModule } from '@sentry/nestjs/setup';
import { validateEnv } from './infrastructure/config/env.schema';
import { HealthModule } from './infrastructure/health/health.module';
import { PrismaModule } from './infrastructure/prisma/prisma.module';
import { QueueModule } from './infrastructure/queue/queue.module';
import { RealtimeModule } from './infrastructure/realtime/realtime.module';
import { RedisModule } from './infrastructure/redis/redis.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
      validate: (config: Record<string, unknown>) => validateEnv(config),
    }),
    SentryModule.forRoot(),
    PrismaModule,
    RedisModule,
    QueueModule,
    RealtimeModule,
    HealthModule,
  ],
})
export class AppModule {}
