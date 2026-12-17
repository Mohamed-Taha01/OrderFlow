import { HttpStatus, Injectable } from '@nestjs/common';
import type { CategoryCreate, CategorySummary, CategoryUpdate } from '@orderflow/shared';
import type { CurrentMember } from '../../common/auth/current-member';
import { ApiError, isForeignKeyViolation, isUniqueViolation } from '../../common/errors/api-error';
import { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';

export const categoryNotFound = () => new ApiError(HttpStatus.NOT_FOUND, 'not_found', 'No such category.');

const nameTaken = () =>
  new ApiError(HttpStatus.CONFLICT, 'taken', 'This category name is already taken.', { name: 'taken' });

/** Rethrows a clash on the case-insensitive name index as `fields.name = taken` (FR-002). */
function mapNameClash(error: unknown): never {
  if (isUniqueViolation(error, 'categories_name_uq')) throw nameTaken();
  throw error;
}

const withCount = { _count: { select: { products: true } } } as const;

function summary(category: {
  id: string;
  name: string;
  description: string | null;
  status: CategorySummary['status'];
  sortOrder: number;
  _count: { products: number };
}): CategorySummary {
  return {
    id: category.id,
    name: category.name,
    description: category.description,
    status: category.status,
    sortOrder: category.sortOrder,
    productCount: category._count.products,
  };
}

/** Flat categories, ordered and hidden by the merchant (US5, FR-001 to FR-003). */
@Injectable()
export class CategoriesService {
  constructor(private readonly tenant: TenantService) {}

  list(member: CurrentMember): Promise<CategorySummary[]> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const categories = await tx.category.findMany({
        where: { storeId: member.storeId },
        include: withCount,
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      return categories.map(summary);
    });
  }

  /** A new category goes last. */
  create(member: CurrentMember, input: CategoryCreate): Promise<CategorySummary> {
    return this.tenant
      .withTenant(member.storeId, async (tx) => {
        await this.lockStoreCategories(tx, member.storeId);
        const last = await tx.category.aggregate({ where: { storeId: member.storeId }, _max: { sortOrder: true } });
        const category = await tx.category.create({
          data: {
            storeId: member.storeId,
            name: input.name,
            description: input.description,
            status: input.status ?? 'Active',
            sortOrder: (last._max.sortOrder ?? -1) + 1,
          },
          include: withCount,
        });
        return summary(category);
      })
      .catch(mapNameClash);
  }

  /** Hiding a category changes nothing on its products (US5 scenario 3). */
  update(member: CurrentMember, categoryId: string, input: CategoryUpdate): Promise<CategorySummary> {
    return this.tenant
      .withTenant(member.storeId, async (tx) => {
        await this.find(tx, member.storeId, categoryId);
        const category = await tx.category.update({
          where: { id: categoryId },
          data: input,
          include: withCount,
        });
        return summary(category);
      })
      .catch(mapNameClash);
  }

  /** The ids must be exactly the store's categories; they are renumbered 0..n-1. */
  reorder(member: CurrentMember, ids: readonly string[]): Promise<void> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      await this.lockStoreCategories(tx, member.storeId);
      const categories = await tx.category.findMany({ where: { storeId: member.storeId }, select: { id: true } });
      const current = new Set(categories.map((category) => category.id));
      if (ids.some((id) => !current.has(id))) throw categoryNotFound();
      if (ids.length !== current.size) {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'validation_failed', 'List every category once.', {
          ids: 'order_mismatch',
        });
      }
      for (const [index, id] of ids.entries()) {
        await tx.category.update({ where: { id }, data: { sortOrder: index } });
      }
    });
  }

  /** Only an empty category can go: the products' foreign key refuses otherwise (FR-003). */
  remove(member: CurrentMember, categoryId: string): Promise<void> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      await this.find(tx, member.storeId, categoryId);
      try {
        await tx.category.delete({ where: { id: categoryId } });
      } catch (error) {
        if (isForeignKeyViolation(error)) {
          throw new ApiError(HttpStatus.CONFLICT, 'category_in_use', 'This category has products.');
        }
        throw error;
      }
    });
  }

  private async find(tx: Tx, storeId: string, categoryId: string): Promise<void> {
    const category = await tx.category.findFirst({ where: { id: categoryId, storeId }, select: { id: true } });
    if (!category) throw categoryNotFound();
  }

  /** Serializes "place last" and reordering within one store. */
  private async lockStoreCategories(tx: Tx, storeId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM categories WHERE store_id = ${storeId}::uuid ORDER BY id FOR UPDATE`;
  }
}
