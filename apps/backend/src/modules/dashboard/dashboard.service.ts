import { Injectable } from '@nestjs/common';
import type { DashboardView } from '@orderflow/shared';
import type { CurrentMember } from '../../common/auth/current-member';
import { TenantService } from '../../common/tenant/tenant.service';
import { InventoryService } from '../inventory/inventory.service';
import { OrderRegisterService } from '../orders/order-register.service';
import { StoresService } from '../stores/stores.service';

/**
 * The daily dashboard (plan.md §13.2, specs/011-daily-dashboard research.md
 * R4). It owns no table: it asks the modules that own orders, stock, and the
 * store, inside one transaction, so all seven counters read one snapshot of
 * the member's store.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly tenant: TenantService,
    private readonly stores: StoresService,
    private readonly orders: OrderRegisterService,
    private readonly inventory: InventoryService,
  ) {}

  view(member: CurrentMember): Promise<DashboardView> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      // One transaction is one connection: its queries run one after the other.
      const { lowStockThreshold } = await this.stores.orderSettings(tx, member.storeId);
      const queues = await this.orders.queueCounts(tx, member.storeId);
      const lowStock = await this.inventory.lowStockCount(tx, member.storeId, lowStockThreshold);
      return { queues, lowStock, lowStockThreshold };
    });
  }
}
