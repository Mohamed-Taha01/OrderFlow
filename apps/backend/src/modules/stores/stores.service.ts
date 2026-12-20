import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectDisk, type StorageDisk } from '@nestjs/storage';
import type {
  CreateStoreInput,
  Me,
  PublicStore,
  StoreLogo,
  StoreSettings,
  StoreSettingsUpdate,
} from '@orderflow/shared';
import * as Sentry from '@sentry/nestjs';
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
import { PHOTOS_DISK } from '../../infrastructure/storage/storage.module';
import type { AuthUser } from '../auth/auth-user';
import { AuthService } from '../auth/auth.service';

/** What `GET /api/admin/settings` shows (specs/012-release-candidate contracts/http-api.md). */
const SETTINGS_SELECT = {
  name: true,
  logoUrl: true,
  primaryColor: true,
  defaultLanguage: true,
  description: true,
  contactPhone: true,
  contactEmail: true,
  contactAddress: true,
  slug: true,
  storeCode: true,
  currency: true,
  timezone: true,
  shippingFee: true,
  lowStockThreshold: true,
  requireDifferentReviewer: true,
} as const;

type SettingsRow = Omit<StoreSettings, 'shippingFee' | 'defaultLanguage'> & {
  shippingFee: { toFixed(digits: number): string };
  defaultLanguage: string;
};

function settingsView(store: SettingsRow): StoreSettings {
  return {
    ...store,
    defaultLanguage: store.defaultLanguage === 'en' ? 'en' : 'ar',
    shippingFee: store.shippingFee.toFixed(2),
  };
}

/** The database CHECKs behind each field, for a value that got past the schema. */
const SETTINGS_CHECKS: Record<string, keyof StoreSettings> = {
  stores_shipping_fee_nonneg_check: 'shippingFee',
  stores_low_stock_threshold_nonneg_check: 'lowStockThreshold',
  stores_low_stock_threshold_max_check: 'lowStockThreshold',
  stores_name_not_empty_check: 'name',
  stores_name_length_check: 'name',
  stores_default_language_check: 'defaultLanguage',
  stores_primary_color_check: 'primaryColor',
  stores_description_length_check: 'description',
  stores_contact_phone_check: 'contactPhone',
  stores_contact_email_check: 'contactEmail',
  stores_contact_address_length_check: 'contactAddress',
};

const alreadyHasStore = () =>
  new ApiError(HttpStatus.CONFLICT, 'already_has_store', 'This account already has a store.');

@Injectable()
export class StoresService {
  private readonly logger = new Logger(StoresService.name);

  constructor(
    private readonly tenant: TenantService,
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
    @InjectDisk(PHOTOS_DISK) private readonly photos: StorageDisk,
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
      select: {
        name: true,
        slug: true,
        logoUrl: true,
        primaryColor: true,
        defaultLanguage: true,
        description: true,
        contactPhone: true,
        contactEmail: true,
        contactAddress: true,
      },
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
      return settingsView(store);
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
        // Every key of the schema's output is a store column of the same
        // name; a key the request left out is undefined and is not written.
        const data = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
        const store = await tx.store.update({ where: { id: member.storeId }, data, select: SETTINGS_SELECT });
        return settingsView(store);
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
   * specs/012-release-candidate research.md R4: the logo file is already on
   * the photos disk. One transaction locks the store row, swaps in the new
   * address and key, and returns the old key; the old file goes after the
   * commit. If the transaction fails, the new file goes instead, so no file
   * outlives a refused request.
   */
  async setLogo(member: CurrentMember, stored: { key: string }): Promise<StoreLogo> {
    let previous: string | null;
    let logoUrl: string;
    try {
      ({ previous, logoUrl } = await this.tenant.withTenant(member.storeId, async (tx) => {
        const old = await this.lockLogo(tx, member.storeId);
        const url = this.photos.url(stored.key);
        await tx.store.update({
          where: { id: member.storeId },
          data: { logoUrl: url, logoStorageKey: stored.key },
        });
        return { previous: old, logoUrl: url };
      }));
    } catch (error) {
      await this.discardLogo(stored.key);
      throw error;
    }
    if (previous) await this.discardLogo(previous);
    return { logoUrl };
  }

  /** Clears the logo, then deletes its file. No logo is not an error. */
  async removeLogo(member: CurrentMember): Promise<void> {
    const previous = await this.tenant.withTenant(member.storeId, async (tx) => {
      const old = await this.lockLogo(tx, member.storeId);
      if (old) {
        await tx.store.update({ where: { id: member.storeId }, data: { logoUrl: null, logoStorageKey: null } });
      }
      return old;
    });
    if (previous) await this.discardLogo(previous);
  }

  /** The store row, locked against a second logo change; its current file key. */
  private async lockLogo(tx: Tx, storeId: string): Promise<string | null> {
    const rows = await tx.$queryRaw<{ logo_storage_key: string | null }[]>`
      SELECT logo_storage_key FROM stores WHERE id = ${storeId}::uuid FOR UPDATE`;
    return rows[0]?.logo_storage_key ?? null;
  }

  /** A logo file that will not go is logged and left behind, as product photos are. */
  private async discardLogo(key: string): Promise<void> {
    try {
      await this.photos.delete(key);
    } catch (error) {
      this.logger.error('A logo file could not be deleted; it stays on the disk.');
      Sentry.captureException(error);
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
