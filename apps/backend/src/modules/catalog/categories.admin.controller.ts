import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import {
  type CategoryCreate,
  categoryInputSchema,
  type CategorySummary,
  type CategoryUpdate,
  categoryUpdateSchema,
  type OrderedIds,
  orderedIdsSchema,
} from '@orderflow/shared';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { CategoriesService } from './categories.service';

const Id = () => new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND });

/** `/api/admin/categories` (contracts/http-api.md § Categories). Writes need `catalog.manage`. */
@Controller('admin/categories')
export class CategoriesAdminController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  list(@Member() member: CurrentMember): Promise<CategorySummary[]> {
    return this.categories.list(member);
  }

  @Post()
  @RequirePermission('catalog.manage')
  create(
    @Member() member: CurrentMember,
    @Body({ schema: categoryInputSchema }) input: CategoryCreate,
  ): Promise<CategorySummary> {
    return this.categories.create(member, input);
  }

  // Declared before `:id` so `order` is never read as an id.
  @Put('order')
  @RequirePermission('catalog.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  reorder(@Member() member: CurrentMember, @Body({ schema: orderedIdsSchema }) input: OrderedIds): Promise<void> {
    return this.categories.reorder(member, input.ids);
  }

  @Patch(':id')
  @RequirePermission('catalog.manage')
  update(
    @Member() member: CurrentMember,
    @Param('id', Id()) id: string,
    @Body({ schema: categoryUpdateSchema }) input: CategoryUpdate,
  ): Promise<CategorySummary> {
    return this.categories.update(member, id, input);
  }

  @Delete(':id')
  @RequirePermission('catalog.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Member() member: CurrentMember, @Param('id', Id()) id: string): Promise<void> {
    return this.categories.remove(member, id);
  }
}
