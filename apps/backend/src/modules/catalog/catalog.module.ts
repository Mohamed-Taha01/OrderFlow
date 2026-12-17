import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { CategoriesAdminController } from './categories.admin.controller';
import { CategoriesService } from './categories.service';
import { ProductImagesAdminController } from './product-images.admin.controller';
import { ProductImagesService } from './product-images.service';
import { ProductsAdminController } from './products.admin.controller';
import { ProductsService } from './products.service';

/** Categories, products, variants, and photos (specs/003-product-catalog, research.md R12). */
@Module({
  imports: [InventoryModule],
  controllers: [CategoriesAdminController, ProductsAdminController, ProductImagesAdminController],
  providers: [CategoriesService, ProductsService, ProductImagesService],
  exports: [ProductsService],
})
export class CatalogModule {}
