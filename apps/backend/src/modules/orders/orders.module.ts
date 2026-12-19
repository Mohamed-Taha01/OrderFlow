import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { MembersModule } from '../stores/members.module';
import { StoresModule } from '../stores/stores.module';
import { CustomersAdminController } from './customers.admin.controller';
import { ManualOrdersService } from './manual-orders.service';
import { OrderConfirmationService } from './order-confirmation.service';
import { OrderRegisterService } from './order-register.service';
import { OrdersAdminController } from './orders.admin.controller';
import { OrdersPublicController } from './orders.public.controller';
import { OrdersService } from './orders.service';

/**
 * Orders: the storefront checkout (specs/005-storefront-checkout) and the
 * admin register and manual orders (specs/006-admin-orders research.md R1),
 * and confirmation, deposit, and cancellation (specs/007-order-confirmation).
 * The catalog is reached only through its exported services, the store
 * through `StoresService`, and authors' emails through `MembersService`.
 */
@Module({
  imports: [CatalogModule, StoresModule, MembersModule],
  controllers: [OrdersPublicController, OrdersAdminController, CustomersAdminController],
  providers: [OrdersService, OrderRegisterService, ManualOrdersService, OrderConfirmationService],
  // The fulfillment module reads orders through the register (specs/008-ready-list-picking R2).
  exports: [OrderRegisterService],
})
export class OrdersModule {}
