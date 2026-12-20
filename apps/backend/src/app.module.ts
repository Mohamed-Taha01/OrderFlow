import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { SentryModule } from '@sentry/nestjs/setup';
import { AccessModule } from './common/auth/access.module';
import { TenantModule } from './common/tenant/tenant.module';
import { validateEnv } from './infrastructure/config/env.schema';
import { MailModule } from './infrastructure/mail/mail.module';
import { HealthModule } from './infrastructure/health/health.module';
import { PrismaModule } from './infrastructure/prisma/prisma.module';
import { QueueModule } from './infrastructure/queue/queue.module';
import { RealtimeModule } from './infrastructure/realtime/realtime.module';
import { RedisModule } from './infrastructure/redis/redis.module';
import { StorageModule } from './infrastructure/storage/storage.module';
import { AuthModule, authenticationModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { FulfillmentModule } from './modules/fulfillment/fulfillment.module';
import { OrdersModule } from './modules/orders/orders.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { ShipmentsModule } from './modules/shipments/shipments.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { StoresModule } from './modules/stores/stores.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
      validate: (config: Record<string, unknown>) => validateEnv(config),
    }),
    SentryModule.forRoot(),
    // First of the guard modules: the sign-in guard must run before the member
    // and permission guards (research.md R6).
    authenticationModule,
    AccessModule,
    PrismaModule,
    TenantModule,
    MailModule,
    RedisModule,
    QueueModule,
    RealtimeModule,
    HealthModule,
    StorageModule,
    AuthModule,
    StoresModule,
    InventoryModule,
    CatalogModule,
    OrdersModule,
    FulfillmentModule,
    ShipmentsModule,
    DashboardModule,
  ],
})
export class AppModule {}
