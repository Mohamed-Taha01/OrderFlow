import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { StoresModule } from '../stores/stores.module';
import { OrdersPublicController } from './orders.public.controller';
import { OrdersService } from './orders.service';

/**
 * Orders, arriving with the storefront checkout (specs/005-storefront-checkout
 * research.md R1). The catalog is reached only through `StorefrontService`,
 * the store through `StoresService`. Admin order screens join in week 6.
 */
@Module({
  imports: [CatalogModule, StoresModule],
  controllers: [OrdersPublicController],
  providers: [OrdersService],
})
export class OrdersModule {}
