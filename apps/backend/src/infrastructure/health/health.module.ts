import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { RedisModule } from '../redis/redis.module';
import { RedisService } from '../redis/redis.service';
import { CacheHealth, DatabaseHealth } from './dependencies';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  imports: [PrismaModule, RedisModule],
  controllers: [HealthController],
  providers: [
    HealthService,
    { provide: DatabaseHealth, useExisting: PrismaService },
    { provide: CacheHealth, useExisting: RedisService },
  ],
})
export class HealthModule {}
