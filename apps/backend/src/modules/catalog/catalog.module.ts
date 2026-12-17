import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { StoresModule } from '../stores/stores.module';
import { CategoriesAdminController } from './categories.admin.controller';
import { CategoriesService } from './categories.service';
import { ProductImagesAdminController } from './product-images.admin.controller';
import { ProductImagesService } from './product-images.service';
import { ProductsAdminController } from './products.admin.controller';
import { ProductsService } from './products.service';
import { StorefrontPublicController } from './storefront.public.controller';
import { StorefrontService } from './storefront.service';

/**
 * Categories, products, variants, and photos (specs/003-product-catalog,
 * research.md R12), and the storefront's read of them (specs/004-storefront
 * research.md R2). `stores` is reached only through `StoresService`.
 */
@Module({
  imports: [InventoryModule, StoresModule],
  controllers: [
    CategoriesAdminController,
    ProductsAdminController,
    ProductImagesAdminController,
    StorefrontPublicController,
  ],
  providers: [CategoriesService, ProductsService, ProductImagesService, StorefrontService],
  exports: [ProductsService, StorefrontService],
})
export class CatalogModule {}
