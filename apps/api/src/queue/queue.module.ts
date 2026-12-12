import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ORDERFLOW_QUEUE } from './queue.constants';
import { OrderflowProcessor } from './orderflow.processor';
import { redisOptionsFromUrl } from '../redis/redis.options';

@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        prefix: 'orderflow',
        connection: redisOptionsFromUrl(config.getOrThrow<string>('REDIS_URL')),
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 1_000 },
          removeOnComplete: { age: 24 * 60 * 60, count: 1_000 },
          removeOnFail: { age: 7 * 24 * 60 * 60 },
        },
      }),
    }),
    BullModule.registerQueue({ name: ORDERFLOW_QUEUE }),
  ],
  providers: [OrderflowProcessor],
})
export class QueueModule {}
