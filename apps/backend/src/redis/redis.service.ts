import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;

  constructor(config: ConfigService) {
    this.client = new Redis(config.getOrThrow<string>('REDIS_URL'), {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
    });
    this.client.on('error', () => {
      this.logger.error('Redis is not reachable.');
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.client.disconnect();
  }

  async ping(): Promise<boolean> {
    const result = await this.client.ping();
    return result === 'PONG';
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(this.cacheKey(key));
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    const cacheKey = this.cacheKey(key);
    if (ttlSeconds === undefined) {
      await this.client.set(cacheKey, value);
      return;
    }
    await this.client.set(cacheKey, value, 'EX', ttlSeconds);
  }

  private cacheKey(key: string): string {
    return `orderflow:cache:${key}`;
  }
}
