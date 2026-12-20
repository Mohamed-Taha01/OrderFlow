import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { CreateStoreInput, Me, PublicStore, StoreSettings, StoreSettingsUpdate } from '@orderflow/shared';
import type { CurrentMember } from '../../common/auth/current-member';
import {
  ApiError,
  isCheckViolation,
  isUniqueViolation,
  uniqueViolationToFields,
} from '../../common/errors/api-error';
import { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { AuthUser } from '../auth/auth-user';
import { AuthService } from '../auth/auth.service';

const SETTINGS_SELECT = { shippingFee: true, lowStockThreshold: true, requireDifferentReviewer: true } as const;

/** The database CHECKs behind each setting, for a value that got past the schema. */
const SETTINGS_CHECKS: Record<string, keyof StoreSettings> = {
  stores_shipping_fee_nonneg_check: 'shippingFee',
  stores_low_stock_threshold_nonneg_check: 'lowStockThreshold',
  stores_low_stock_threshold_max_check: 'lowStockThreshold',
};

const alreadyHasStore = () =>
  new ApiError(HttpStatus.CONFLICT, 'already_has_store', 'This account already has a store.');

@Injectable()
export class StoresService {
  constructor(
    private readonly tenant: TenantService,
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * US6, FR-024: what the storefront may show about a store, found by its
   * slug. Only the PublicStore columns are selected; the `stores` read policy
   * is open, and no other table is touched. Null for an unknown or disabled
   * store. The slug never grants anything (FR-026).
   */
  async findPublicBySlug(slug: string): Promise<PublicStore | null> {
    const store = await this.prisma.store.findFirst({
      where: { slug, status: 'Active' },
      select: { name: true, slug: true, logoUrl: true, primaryColor: true, defaultLanguage: true },
    });
    if (!store) return null;
    return { ...store, defaultLanguage: store.defaultLanguage === 'en' ? 'en' : 'ar' };
  }

  /**
   * specs/004-storefront research.md R1: the active store a storefront
   * address names, with what the catalog reads need. Reads `stores` only,
   * whose read policy is open; the caller then opens `withTenant(id)`. The
   * id never leaves the API. `shippingFee` is the store's flat fee, two
   * decimals (specs/005-storefront-checkout data-model.md `orders.shipping_fee`).
   */
  async resolvePublic(
    slug: string,
  ): Promise<{ id: string; lowStockThreshold: number; shippingFee: string } | null> {
    const store = await this.prisma.store.findFirst({
      where: { slug, status: 'Active' },
      select: { id: true, lowStockThreshold: true, shippingFee: true },
    });
    return store ? { ...store, shippingFee: store.shippingFee.toFixed(2) } : null;
  }

  /**
   * What staff orders need from the store, read in the caller's tenant
   * transaction (specs/006-admin-orders research.md R7, R11): the flat
   * shipping fee (two decimals), the low-stock threshold, the timezone
   * that dates are read in, and whether a reviewer must differ from the
   * preparer (specs/009-fulfillment-close research.md R10).
   */
  async orderSettings(
    tx: Tx,
    storeId: string,
  ): Promise<{
    shippingFee: string;
    lowStockThreshold: number;
    timezone: string;
    requireDifferentReviewer: boolean;
  }> {
    const store = await tx.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { shippingFee: true, lowStockThreshold: true, timezone: true, requireDifferentReviewer: true },
    });
    return { ...store, shippingFee: store.shippingFee.toFixed(2) };
  }

  /**
   * specs/011-daily-dashboard research.md R6: the settings `settings.manage`
   * covers this week, for the member's own store. The guard has checked the
   * permission; RLS (`stores_update`) limits any write to `app.store_id`.
   */
  settings(member: CurrentMember): Promise<StoreSettings> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const store = await tx.store.findUniqueOrThrow({ where: { id: member.storeId }, select: SETTINGS_SELECT });
      return { ...store, shippingFee: store.shippingFee.toFixed(2) };
    });
  }

  /**
   * Writes only the fields sent (research.md R7: the last save wins per
   * field). The fee applies to quotes and orders created afterwards; orders
   * keep the fee they were created with (plan.md §7.1).
   */
  async updateSettings(member: CurrentMember, input: StoreSettingsUpdate): Promise<StoreSettings> {
    try {
      return await this.tenant.withTenant(member.storeId, async (tx) => {
        const store = await tx.store.update({
          where: { id: member.storeId },
          data: {
            ...(input.shippingFee !== undefined ? { shippingFee: input.shippingFee } : {}),
            ...(input.lowStockThreshold !== undefined ? { lowStockThreshold: input.lowStockThreshold } : {}),
            ...(input.requireDifferentReviewer !== undefined
              ? { requireDifferentReviewer: input.requireDifferentReviewer }
              : {}),
          },
          select: SETTINGS_SELECT,
        });
        return { ...store, shippingFee: store.shippingFee.toFixed(2) };
      });
    } catch (error) {
      for (const [constraint, field] of Object.entries(SETTINGS_CHECKS)) {
        if (isCheckViolation(error, constraint)) {
          throw new ApiError(HttpStatus.BAD_REQUEST, 'invalid_input', 'The setting is out of range.', {
            [field]: 'invalid',
          });
        }
      }
      throw error;
    }
  }

  /**
   * plan.md §13.1, FR-009: the store, its default warehouse (the week-1
   * stores_default_warehouse trigger), and the creator's active owner
   * membership with every permission (the owner trigger), all at once or
   * not at all. The order counter waits for the first order.
   *
   * The id is made here so the transaction can set app.store_id before the
   * store exists: the RLS policies then accept all three rows.
   */
  async create(user: AuthUser, input: CreateStoreInput): Promise<Me> {
    const existing = await this.tenant.withUser(user.id, (tx) =>
      tx.storeMembership.findUnique({ where: { userId: user.id }, select: { id: true } }),
    );
    if (existing) throw alreadyHasStore();

    const storeId = randomUUID();
    try {
      await this.tenant.withTenant(storeId, async (tx) => {
        await tx.store.create({
          data: { id: storeId, name: input.name, slug: input.slug, storeCode: input.storeCode },
          select: { id: true },
        });
        await tx.storeMembership.create({
          data: { storeId, userId: user.id, isOwner: true, status: 'Active' },
          select: { id: true },
        });
      });
    } catch (error) {
      // The unique indexes, not a check before the insert, decide races (SC-002).
      const taken = uniqueViolationToFields(error, {
        stores_slug_key: 'slug',
        stores_store_code_key: 'storeCode',
      });
      if (taken) throw taken;
      if (isUniqueViolation(error, 'store_memberships_user_id_key')) throw alreadyHasStore();
      throw error;
    }
    return this.auth.me(user);
  }
}
