import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { type Tx, withTenant, withUser } from './with-tenant';

/** `withTenant` and `withUser` bound to the app's Prisma client. */
@Injectable()
export class TenantService {
  constructor(private readonly prisma: PrismaService) {}

  withTenant<T>(storeId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withTenant(this.prisma, storeId, fn);
  }

  withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withUser(this.prisma, userId, fn);
  }
}
