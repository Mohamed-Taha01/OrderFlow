import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  type AddVariants,
  addVariantsSchema,
  type CreateProduct,
  createProductSchema,
  type Page,
  type ProductDetail,
  type ProductRow,
  type UpdateProduct,
  updateProductSchema,
  type UpdateVariant,
  updateVariantSchema,
  type VariantDetail,
  type VariantPick,
} from '@orderflow/shared';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import {
  type ProductListQuery,
  productListQuerySchema,
  type VariantSearchQuery,
  variantSearchQuerySchema,
} from './catalog.schemas';
import { ProductsService } from './products.service';

/** An id that is not a uuid is just an unknown record: 404, like another store's (FR-028). */
const Id = () => new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND });

/**
 * `/api/admin/products` and `/api/admin/variants` (contracts/http-api.md).
 * Reading needs an active member; changing the catalog needs `catalog.manage`.
 */
@Controller('admin')
export class ProductsAdminController {
  constructor(private readonly products: ProductsService) {}

  @Get('products')
  list(
    @Member() member: CurrentMember,
    @Query({ schema: productListQuerySchema }) query: ProductListQuery,
  ): Promise<Page<ProductRow>> {
    return this.products.list(member, query);
  }

  @Post('products')
  @RequirePermission('catalog.manage')
  create(
    @Member() member: CurrentMember,
    @Body({ schema: createProductSchema }) input: CreateProduct,
  ): Promise<ProductDetail> {
    return this.products.create(member, input);
  }

  @Get('products/:id')
  get(@Member() member: CurrentMember, @Param('id', Id()) id: string): Promise<ProductDetail> {
    return this.products.get(member, id);
  }

  @Patch('products/:id')
  @RequirePermission('catalog.manage')
  update(
    @Member() member: CurrentMember,
    @Param('id', Id()) id: string,
    @Body({ schema: updateProductSchema }) input: UpdateProduct,
  ): Promise<ProductDetail> {
    return this.products.update(member, id, input);
  }

  @Delete('products/:id')
  @RequirePermission('catalog.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Member() member: CurrentMember, @Param('id', Id()) id: string): Promise<void> {
    return this.products.removeProduct(member, id);
  }

  @Post('products/:id/variants')
  @RequirePermission('catalog.manage')
  addVariants(
    @Member() member: CurrentMember,
    @Param('id', Id()) id: string,
    @Body({ schema: addVariantsSchema }) input: AddVariants,
  ): Promise<ProductDetail> {
    return this.products.addVariants(member, id, input);
  }

  @Get('variants')
  searchVariants(
    @Member() member: CurrentMember,
    @Query({ schema: variantSearchQuerySchema }) query: VariantSearchQuery,
  ): Promise<VariantPick[]> {
    return this.products.searchVariants(member, query.q, query.forSale);
  }

  @Patch('variants/:id')
  @RequirePermission('catalog.manage')
  updateVariant(
    @Member() member: CurrentMember,
    @Param('id', Id()) id: string,
    @Body({ schema: updateVariantSchema }) input: UpdateVariant,
  ): Promise<VariantDetail> {
    return this.products.updateVariant(member, id, input);
  }

  @Delete('variants/:id')
  @RequirePermission('catalog.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeVariant(@Member() member: CurrentMember, @Param('id', Id()) id: string): Promise<void> {
    return this.products.removeVariant(member, id);
  }
}
