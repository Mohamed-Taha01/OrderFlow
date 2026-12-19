import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Adjustment, GoodsReceipt, StockView, VariantStock } from '@orderflow/shared';
import type { CurrentMember } from '../../common/auth/current-member';
import { ApiError, isCheckViolation, isUniqueViolation } from '../../common/errors/api-error';
import { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';
import { MOVEMENTS_PAGE_SIZE } from './inventory.schemas';

export const variantNotFound = () => new ApiError(HttpStatus.NOT_FOUND, 'not_found', 'No such variant.');

const openingExists = () =>
  new ApiError(HttpStatus.CONFLICT, 'opening_exists', 'This variant already has stock movements.');

/** The reason written on every opening movement (data-model.md § Stock movement). */
export const OPENING_REASON = 'Opening balance';
/** The reason of a receipt without a note (research.md R6). */
export const RECEIPT_REASON = 'Goods receipt';

export interface OpeningLine {
  variantId: string;
  quantity: number;
}

/**
 * The stock ledger: opening balances, goods receipts, adjustments, balances,
 * and history (research.md R12). It only inserts movements: the
 * stock_movements_apply_to_inventory trigger applies each to physical
 * quantity, so this service never writes it (contracts/database.md).
 */
@Injectable()
export class InventoryService {
  constructor(private readonly tenant: TenantService) {}

  /**
   * One `Opening` movement per line above 0, inside the caller's transaction
   * (research.md R5). The balance row is locked first, so a receipt or another
   * opening on the same variant waits, and any earlier movement refuses the
   * opening with 409 `opening_exists`.
   */
  async recordOpenings(tx: Tx, member: CurrentMember, lines: readonly OpeningLine[]): Promise<void> {
    for (const line of lines) {
      if (line.quantity <= 0) continue;
      await this.lockBalance(tx, member.storeId, line.variantId);
      const earlier = await tx.stockMovement.count({
        where: { storeId: member.storeId, variantId: line.variantId },
      });
      if (earlier > 0) throw openingExists();
      try {
        await tx.stockMovement.create({
          data: {
            storeId: member.storeId,
            variantId: line.variantId,
            movementType: 'Opening',
            quantity: line.quantity,
            reason: OPENING_REASON,
            createdById: member.userId,
          },
        });
      } catch (error) {
        if (isUniqueViolation(error, 'stock_movements_one_opening_uq')) throw openingExists();
        throw error;
      }
    }
  }

  /** `POST /admin/variants/:id/opening`: 0 writes nothing, but still answers the balance. */
  openingBalance(member: CurrentMember, variantId: string, quantity: number): Promise<VariantStock> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      await this.lockBalance(tx, member.storeId, variantId);
      await this.recordOpenings(tx, member, [{ variantId, quantity }]);
      return this.read(tx, member.storeId, variantId, 1);
    });
  }

  /**
   * US3: one `Receipt` movement per line, all sharing a new reference, in one
   * transaction (research.md R6). A variant the store does not have answers
   * 404 and nothing is saved. Archived variants are accepted: goods still arrive.
   */
  receive(member: CurrentMember, input: GoodsReceipt): Promise<{ receiptId: string; movements: number }> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const ids = input.lines.map((line) => line.variantId);
      const found = await tx.productVariant.count({ where: { storeId: member.storeId, id: { in: ids } } });
      if (found !== ids.length) throw variantNotFound();
      const receiptId = randomUUID();
      await tx.stockMovement.createMany({
        data: input.lines.map((line) => ({
          storeId: member.storeId,
          variantId: line.variantId,
          movementType: 'Receipt' as const,
          quantity: line.quantity,
          reason: input.note ?? RECEIPT_REASON,
          referenceType: 'GoodsReceipt',
          referenceId: receiptId,
          createdById: member.userId,
        })),
      });
      return { receiptId, movements: input.lines.length };
    });
  }

  /**
   * US7: a signed correction with a reason (FR-027). Below reserved, the
   * inventory CHECK fails inside the trigger and the movement rolls back with
   * it: 409 `below_reserved`.
   */
  adjust(member: CurrentMember, variantId: string, input: Adjustment): Promise<VariantStock> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      await this.lockBalance(tx, member.storeId, variantId);
      try {
        await tx.stockMovement.create({
          data: {
            storeId: member.storeId,
            variantId,
            movementType: 'Adjustment',
            quantity: input.quantity,
            reason: input.reason,
            createdById: member.userId,
          },
        });
      } catch (error) {
        // reserved_quantity >= 0 too, so this one CHECK also stops physical below zero.
        if (isCheckViolation(error, 'inventory_physical_gte_reserved_check')) {
          throw new ApiError(
            HttpStatus.CONFLICT,
            'below_reserved',
            'The stock would fall below what is reserved.',
          );
        }
        throw error;
      }
      return this.read(tx, member.storeId, variantId, 1);
    });
  }

  /** `GET /admin/variants/:id/stock`: the balance and one page of history, newest first. */
  stock(member: CurrentMember, variantId: string, page: number): Promise<VariantStock> {
    return this.tenant.withTenant(member.storeId, (tx) => this.read(tx, member.storeId, variantId, page));
  }

  /**
   * Physical, reserved, and available per variant, in the caller's
   * transaction (specs/009-fulfillment-close research.md R10). Another module
   * reads stock through this, never through the `inventory` table. A variant
   * of another store is simply absent.
   */
  async balancesIn(tx: Tx, storeId: string, variantIds: readonly string[]): Promise<Map<string, StockView>> {
    const balances = new Map<string, StockView>();
    if (variantIds.length === 0) return balances;
    const rows = await tx.inventory.findMany({
      where: { storeId, variantId: { in: [...variantIds] } },
      select: { variantId: true, physicalQuantity: true, reservedQuantity: true },
    });
    for (const row of rows) {
      const previous = balances.get(row.variantId) ?? { physical: 0, reserved: 0, available: 0 };
      const physical = previous.physical + row.physicalQuantity;
      const reserved = previous.reserved + row.reservedQuantity;
      balances.set(row.variantId, { physical, reserved, available: physical - reserved });
    }
    return balances;
  }

  /** Locks the variant's balance row for this transaction, or 404 when the store has no such variant. */
  private async lockBalance(tx: Tx, storeId: string, variantId: string): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM inventory
       WHERE store_id = ${storeId}::uuid AND variant_id = ${variantId}::uuid
       FOR UPDATE`;
    if (rows.length === 0) throw variantNotFound();
  }

  private async read(tx: Tx, storeId: string, variantId: string, page: number): Promise<VariantStock> {
    const variant = await tx.productVariant.findFirst({
      where: { id: variantId, storeId },
      select: { id: true, sku: true, inventory: { select: { physicalQuantity: true, reservedQuantity: true } } },
    });
    if (!variant) throw variantNotFound();
    const where = { storeId, variantId };
    // One transaction is one connection: its queries run one after the other.
    const total = await tx.stockMovement.count({ where });
    const movements = await tx.stockMovement.findMany({
      where,
      include: { createdBy: { select: { id: true, email: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * MOVEMENTS_PAGE_SIZE,
      take: MOVEMENTS_PAGE_SIZE,
    });
    const physical = variant.inventory.reduce((sum, row) => sum + row.physicalQuantity, 0);
    const reserved = variant.inventory.reduce((sum, row) => sum + row.reservedQuantity, 0);
    return {
      variantId: variant.id,
      sku: variant.sku,
      physical,
      reserved,
      available: physical - reserved,
      movements: {
        items: movements.map((movement) => ({
          id: movement.id,
          type: movement.movementType,
          quantity: movement.quantity,
          reason: movement.reason,
          referenceType: movement.referenceType,
          referenceId: movement.referenceId,
          createdBy: { id: movement.createdBy.id, email: movement.createdBy.email },
          createdAt: movement.createdAt.toISOString(),
        })),
        page,
        pageSize: MOVEMENTS_PAGE_SIZE,
        total,
      },
    };
  }
}
